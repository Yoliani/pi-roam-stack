// What a harness that leads asks for (`lead.ts`), done through Pi: each call becomes a fixed script for Pi's own code
// mode, which runs it as any agent's. So the names, the models offered, the machines, the switch for subagents and the
// permissions are checked by Pi and by `permissions-server.ts`, and the call shows in the chat. Of the harness come only
// values, put in as JSON: it never reaches code mode itself, nor another tool of Pi's.
//
// It leads other harnesses, which get at most what its chat may, and Pi's own agents on the models of Pi's other providers.
// Those have Pi's tools and don't ask before they act, in every mode of the chat: the owner of this plugin wants it so, and
// the page and the tools' words say it. Of Pi's agents it leads only those it started from this chat.

import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { HARNESS_IDS, HARNESSES, type HarnessId } from "../harnesses.ts";
import type { Level } from "../levels.ts";
import { harnessIn } from "./contract.ts";
import { type LeadAnswer, type LeadCall, refused } from "./lead.ts";
import {
	isOurs,
	isWithin,
	makeWorktree,
	overlap,
	realFolders,
	type Shell,
	takeBack,
	type Worktree,
} from "./worktree.ts";

/** A subagent of the chat that a harness works on. */
export type Child = {
	readonly conversation: ConversationKey;
	readonly name: string;
	/** As `models` names it. */
	readonly model: string;
	/** An agent of Pi's own, not a harness. */
	readonly isPis: boolean;
	/** Where it works; `null`: where the chat does; `""`: on another machine. */
	readonly folder: string | null;
	readonly isWorking: boolean;
	/** It is done, and what it reports waits to be read by the one that started it. */
	readonly hasReport: boolean;
	/** What it asks a person; `""`: nothing. */
	readonly waits: string;
};

/** The chat that leads, as it is at one call. */
export type Leader = {
	/** The harnesses' provider, as choices name it. */
	readonly provider: ModelChoice["provider"];
	readonly model: string;
	readonly effort: string;
	readonly harness: HarnessId;
	readonly level: Level;
	readonly folder: string;
	readonly shell: Shell;
	/** Its subagents on harnesses and those of Pi's it started, without those put away. */
	children(): Promise<readonly Child[]>;
	/** The models of every provider this chat's agents may use now, as Pi lists them. */
	offered(): Promise<readonly ProviderRows[]>;
	/** Whether a subagent that isn't put away has `name`, on whatever model. */
	isTaken(name: string): boolean;
};

/** A script for code mode, and what to do when it failed; or the answer at once. */
export type Done = { readonly code: string; readonly undo?: () => Promise<void> } | { readonly answer: LeadAnswer };

/** The longest answer of a subagent that is read back. */
const ANSWER_MAX = 20_000;
/** How many models one call lists; each kind has half of it, and what the other leaves. */
const MODELS_MAX = 60;

/** How many signs of a provider's id its models carry: the end, as the start only tells when it was made. */
const PROVIDER_SIGNS = 8;
/** The id a harness knows one of Pi's models by: two providers may have the same model. */
export const pisModel = (provider: string, model: string): string => `pi/${provider.slice(-PROVIDER_SIGNS)}/${model}`;

/** The provider and model `id` names among `rows`; `undefined`: none, or not only one. */
function pisModelIn(id: string, rows: readonly ProviderRows[]) {
	const found = rows.flatMap((row) =>
		row.models.filter(({ model }) => pisModel(row.provider, model) === id).map((one) => ({ row, one })),
	);
	return found.length === 1 ? found[0] : undefined;
}

/**
 * `given` as an id of `models`: a harness may be named as people do ("Claude Code"), and a mention tells a model by its
 * provider's whole id. Anything else stays as it is.
 */
function meant(given: string, own: string): string {
	const said = given.trim().toLowerCase();
	const harness = HARNESS_IDS.find((id) => HARNESSES[id].title.toLowerCase() === said);
	if (harness !== undefined) return harness;
	const [, provider = "", model = ""] = /^([0-9a-f-]{36})\/(.+)$/.exec(given) ?? [];
	if (provider === "") return given;
	return provider === own ? model : pisModel(provider, model);
}

const no = (text: string): Done => ({ answer: refused(text) });
/** `value` as an expression. Every key is ours; JSON's texts are JavaScript's. */
const json = (value: unknown): string => JSON.stringify(value ?? null);

export async function lead({ tool, args }: LeadCall, leader: Leader): Promise<Done> {
	const text = (name: string): string | undefined => (typeof args[name] === "string" ? args[name] : undefined);
	switch (tool) {
		case "models":
			return { code: modelsScript(leader.provider, text("find") ?? "") };
		case "delegate":
			return delegate(leader, {
				name: text("name")!,
				task: text("task")!,
				model: text("model"),
				effort: text("effort"),
				folder: text("folder"),
				wantsWorktree: args.worktree === true,
			});
		case "children": {
			const children = await leader.children();
			const name = text("name");
			if (name === undefined) return { code: `return ${json(children.map(shown))};` };
			const one = children.find((child) => child.name === name);
			if (one === undefined) return no(noSuch(name, children));
			return {
				code: [
					`const { text = "" } = await tools.pi__subagents__tools__answer(${json({ name })});`,
					`return { ...${json(shown(one))}, answer: text.slice(0, ${ANSWER_MAX}) };`,
				].join("\n"),
			};
		}
		case "message":
		case "stop": {
			const children = await leader.children();
			const name = text("name")!;
			const one = children.find((child) => child.name === name);
			if (one === undefined) return no(noSuch(name, children));
			// Started elsewhere while this chat was on Bypass, which it isn't any more. Pi's agents work anywhere.
			if (
				tool === "message" &&
				!one.isPis &&
				leader.level !== "bypass" &&
				one.folder !== null &&
				!isOurs(one.folder)
			) {
				const [own = "", folder = ""] = await realFolders(leader.shell, [leader.folder, one.folder]);
				if (one.folder === "" || !isWithin(own, folder))
					return no(
						`This chat isn't on Bypass any more, and ${name} works outside its folder. A person can write to it.`,
					);
			}
			return {
				code:
					tool === "stop"
						? `return await tools.pi__subagents__tools__stop(${json({ name, archive: args.archive === true })});`
						: `return await tools.pi__subagents__tools__send(${json({ to: name, message: text("text")! })});`,
			};
		}
	}
}

const REPORTS = "done, its report is on its way to you";

const shown = ({ name, model, folder, isWorking, hasReport, waits }: Child) => ({
	name,
	model,
	state: waits !== "" ? "waits for a person" : isWorking ? "working" : hasReport ? REPORTS : "idle",
	...(folder !== null && folder !== "" && { folder }),
	...(waits !== "" && { asks: waits.slice(0, 300) }),
});

const noSuch = (name: string, children: readonly Child[]): string =>
	`You have no agent named ${JSON.stringify(name)}. ${children.length === 0 ? "None is there." : `There are: ${children.map((one) => one.name).join(", ")}.`}`;

/** Pi's own list, by ids and efforts: the harnesses' rows, and those of its other providers as agents of Pi's. */
const modelsScript = (provider: string, query: string): string =>
	[
		"const lists = await tools.pi__providers__model_provider__models({});",
		`const words = ${json(query.toLowerCase().split(/\s+/).filter(Boolean))};`,
		'const fits = ({ model, name }) => words.every((word) => (model + " " + name).toLowerCase().includes(word));',
		"const row = (model, name, levels) => ({ model, name,",
		'\tefforts: levels.filter((level) => level !== "off" || levels.length > 1) });',
		`const harnesses = lists.filter((list) => list.provider === ${json(provider)}).flatMap((list) => list.models.map((one) =>`,
		'\trow(one.model, one.name.replace(/ \\((asks nothing|changes files unasked)\\)/, ""), one.thinkingLevels))).filter(fits);',
		`const pis = lists.filter((list) => list.provider !== ${json(provider)}).flatMap((list) => list.models.map((one) =>`,
		`\trow("pi/" + list.provider.slice(-${PROVIDER_SIGNS}) + "/" + one.model, "Pi's agent on " + one.name + " (" + list.name + ")", one.thinkingLevels))).filter(fits);`,
		`const half = ${MODELS_MAX / 2};`,
		`const some = harnesses.slice(0, Math.max(half, ${MODELS_MAX} - pis.length));`,
		`const others = pis.slice(0, ${MODELS_MAX} - some.length);`,
		"return { harnesses: some, pisAgents: others,",
		"\t...(harnesses.length > some.length && { moreHarnesses: harnesses.length - some.length }),",
		"\t...(pis.length > others.length && { morePisAgents: pis.length - others.length }) };",
	].join("\n");

type Wanted = {
	readonly name: string;
	readonly task: string;
	readonly model: string | undefined;
	readonly effort: string | undefined;
	readonly folder: string | undefined;
	readonly wantsWorktree: boolean;
};

async function delegate(leader: Leader, wanted: Wanted): Promise<Done> {
	const { name, task, wantsWorktree } = wanted;
	const { shell, level } = leader;
	const model = wanted.model === undefined ? leader.model : meant(wanted.model, leader.provider);
	const harness = harnessIn(model);
	// Looked up in Pi's list as it is now: the harness names no provider, only what that list has.
	const pis = harness === undefined ? pisModelIn(model, await leader.offered()) : undefined;
	const isPis = pis !== undefined && pis.row.provider !== leader.provider;
	if (harness === undefined && !isPis)
		return no(`There is no model ${JSON.stringify(model.slice(0, 100))}. Ask \`models\` for the ids.`);
	// Before a worktree is made: Pi would refuse it too.
	if (name.toLowerCase() === "main") return no("main is this chat. Give it another name.");
	const children = await leader.children();
	if (leader.isTaken(name))
		return no(
			children.some((child) => child.name === name)
				? `An agent named ${name} is there already. Write to it with \`message\`, or choose another name.`
				: `An agent named ${name} is there already, which you didn't start and can't write to. Choose another name.`,
		);
	const thinking = wanted.effort ?? (wanted.model === undefined ? leader.effort : "off");

	const isElsewhere = wanted.folder !== undefined;
	const asked = wanted.folder ?? leader.folder;
	const at = /^[/~]/.test(asked) ? asked : `${leader.folder}/${asked}`;
	// In a chat that may only plan, the harnesses only read: nobody has to keep away from them.
	const mayChange = (one: { readonly isPis: boolean }) => one.isPis || level !== "plan";
	const working = children.filter((child) => child.isWorking && child.folder !== "" && mayChange(child));
	const [own = "", folder = "", ...others] = await realFolders(shell, [
		leader.folder,
		at,
		...working.map((child) => child.folder ?? leader.folder),
	]);
	if (folder === "") return no(`There is no folder ${asked} on this machine.`);
	// What a harness may change unasked goes by its folder: another one would be more than this chat may. Pi's agents work
	// with Pi's tools, wherever this session's agents may.
	if (!isPis && level !== "bypass" && !isWithin(own, folder))
		return no(
			`This chat isn't on Bypass, so an agent works in its folder or below it, not in ${folder}. A person can change that.`,
		);

	const isShared = others.some((one) => one !== "" && overlap(folder, one));
	const changesNothing = !mayChange({ isPis });
	if (wantsWorktree && changesNothing)
		return no("This chat may only plan, so no worktree is made. Leave `worktree` out.");
	let tree: Worktree | undefined;
	if (wantsWorktree || (isShared && !changesNothing)) {
		tree = await makeWorktree(shell, folder, name);
		if (tree === undefined && wantsWorktree)
			return no(`${folder} isn't in a git repository with a commit, so it can't have a worktree.`);
	}
	const notes = [
		tree !== undefined && !wantsWorktree ? "Another agent works in that folder, so it got a worktree." : "",
		tree !== undefined && tree.left > 0
			? `${tree.left} changes in that folder aren't committed, so they aren't in its worktree.`
			: "",
		tree === undefined && isShared && !changesNothing
			? "Another agent works in the same folder, and it isn't a git repository: see that they don't change the same files."
			: "",
		"Its report comes to you as a message.",
	].filter((note) => note !== "");
	const spawned = {
		name,
		task: tree === undefined ? task : `${task}\n\n${aboutWorktree(tree)}`,
		model: { provider: pis?.row.provider ?? leader.provider, model: pis?.one.model ?? model, thinking },
		...(tree !== undefined ? { location: { folder: tree.folder } } : isElsewhere && { location: { folder } }),
	};
	const started = {
		started: name,
		agent: harness === undefined ? "Pi" : HARNESSES[harness].title,
		model,
		folder: tree?.folder ?? folder,
		...(tree !== undefined && { branch: tree.branch, from: tree.commit }),
		note: notes.join(" "),
	};
	const made = tree;
	return {
		code: [
			`const { note, conversation } = await tools.pi__subagents__tools__spawn(${json(spawned)});`,
			`return { ...${json(started)}, conversation, ...(note && { problem: note }) };`,
		].join("\n"),
		...(made !== undefined && {
			undo: async () => {
				if (!leader.isTaken(name)) await takeBack(shell, folder, made);
			},
		}),
	};
}

const aboutWorktree = ({ folder, branch, commit }: Worktree): string =>
	`You work in a git worktree of your own: ${folder}, on the branch ${branch}, cut from ${commit}. Work only there. Commit ` +
	"what you did on that branch. Don't merge, push or delete anything, and don't remove the worktree. Name the branch and " +
	"the folder in your last message.";

/** The conversation a `delegate` started, in what its script answered; `undefined`: it was another call. */
export function startedIn(answer: string): ConversationKey | undefined {
	try {
		const { started, conversation } = JSON.parse(answer) as {
			readonly started?: unknown;
			readonly conversation?: unknown;
		};
		return typeof started === "string" && typeof conversation === "string"
			? (conversation as ConversationKey)
			: undefined;
	} catch {
		return undefined;
	}
}

/** What a harness is told of its agents when a restart cut its turn, so that it starts none twice. */
export const aboutChildren = (children: readonly Child[]): string =>
	children.length === 0
		? "You have no agents at work or waiting. One you were about to start wasn't started."
		: `These agents of yours are there, so don't start them again: ${children
				.map((one) => `${one.name} (${shown(one).state}${!one.folder ? "" : `, in ${one.folder}`})`)
				.join(
					", ",
				)}. Each one's report comes to you as a message; an idle one has reported before, or its report is still to come.`;
