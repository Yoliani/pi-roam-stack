// The plugin on the server: a council's settings, and what a person or an agent may do with its discussions. The things
// layer admits by the kind's ticks; which models may be called is asked again at each question.

import {
	type Ctx,
	defineFacet,
	epochNow,
	epochOf,
	forbidden,
	invalid,
	type KindName,
	type PiRoamPrincipal,
	ThingPlace,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime, serveMarks, serveSelections, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	type Chair,
	type CouncilId,
	CouncilKind,
	type DiscussionId,
	isTextOnly,
	type Look,
	type Member,
	ReadAt,
	Setup,
	type Turn,
} from "./contract.ts";
import { Engine, serveEngine } from "./engine.ts";
import { messages } from "./messages.ts";
import { councilPlugin } from "./plugin.ts";
import { AllCouncils } from "./selections.ts";
import { CouncilStore, noDiscussion, serveStore } from "./store.ts";
import { againOf, isOut } from "./turn.ts";

type Root = Ctx<PiRoamPrincipal>;

const NONE = { provider: "", model: "", thinking: "off" } as unknown as ModelChoice;
const EMPTY: Setup = {
	members: [
		{ model: NONE, role: "" },
		{ model: NONE, role: "" },
	],
	chair: { kind: "member", member: 0 },
	rounds: 2,
	waitSeconds: 300,
};
const SetupValue = councilPlugin.thingValue(CouncilKind, "setup", { version: 1, schema: Setup, empty: EMPTY });

export default defineFacet((host) => {
	serveStore(host);
	serveEngine(host);
	serveSelections(host, [AllCouncils]);
	serveMarks(host, [ReadAt]);
	thingServer(host, CouncilKind, {
		values: [SetupValue],
		implement: ({ thing: council, caller, self }) => {
			const store = self.get(CouncilStore, {});
			const engine = self.get(Engine, {});
			const runtime = self.registry(ServerRuntime);
			const setup = SetupValue.at(self, council);
			/** What the council's own place offers its sessions now, asked as the server. */
			const looksOf = (choices: readonly ModelChoice[], ctx: Root) =>
				runtime.value.host.root((root) => looks(council, choices, root), ctx);
			const own = async (discussion: DiscussionId, ctx: Root) => {
				const found = await store.get({ discussion }, ctx);
				if (found?.council !== council) throw noDiscussion();
				return found;
			};
			const checkThere = (found: readonly Look[]) => {
				const gone = found.find(({ there }) => !there);
				if (gone === undefined) return;
				throw forbidden(
					`council: the model ${gone.name} can't be used here any more: a person has to change the council`,
					{
						message: messages.message("modelGone", gone.name),
					},
				);
			};
			return {
				setup: () => setup.value,
				revision: () => self.derive([store.revisions], ([now]) => now[council] ?? 0),
				look: async (_args, ctx) => {
					const { members, chair } = setup.value.value;
					const found = await looksOf([...members.map(({ model }) => model), modelOf(members, chair)], ctx);
					return { members: found.slice(0, -1), chair: found.at(-1)! };
				},
				discussions: async (_args, ctx) => ({ rows: await store.rows({ council }, ctx) }),
				discussion: async ({ discussion }, ctx) => {
					const { title, turns } = await own(discussion, ctx);
					return { title, turns };
				},
				put: async ({ question, material = "", rounds, discussion }, ctx) => {
					if (question.trim() === "")
						throw invalid("args", "council: there is no question", {
							message: messages.message("noQuestion"),
						});
					if (discussion !== undefined) await own(discussion, ctx);
					const { members, chair, waitSeconds, rounds: usual } = setup.value.value;
					const found = await looksOf([...members.map(({ model }) => model), modelOf(members, chair)], ctx);
					checkThere(found);
					const seated = members.map(({ model, role }, at): Member => sat(model, role, found[at]!));
					const turn: Turn = {
						turn: 1,
						question: question.trim(),
						material,
						rounds: rounds ?? usual,
						waitSeconds,
						members: seated,
						chair: {
							...sat(modelOf(members, chair), "", found.at(-1)!),
							member: chair.kind === "member" ? chair.member : -1,
						},
						answers: [],
						outcome: null,
						state: "running",
						why: "",
						detail: "",
						byAgent: caller.kind === "agent",
						spentBefore: 0,
						at: epochNow(),
						endedAt: epochOf(0),
					};
					await engine.ready({}, ctx);
					const begun = await store.begin({ council, discussion: discussion ?? null, turn }, ctx);
					await engine.carry(begun, ctx);
					return begun;
				},
				stop: async ({ discussion }, ctx) => {
					await own(discussion, ctx);
					return engine.stop({ discussion }, ctx);
				},
				resume: async ({ discussion, member }, ctx) => {
					const turn = (await own(discussion, ctx)).turns.at(-1);
					if (turn === undefined || (member === undefined ? turn.state === "done" : !isOut(turn, member)))
						throw noDiscussion();
					const again = againOf(turn, member);
					checkThere(
						await looksOf(
							[...again.members.filter((_, at) => !isOut(again, at)), again.chair].map(({ model }) => model),
							ctx,
						),
					);
					await engine.ready({}, ctx);
					await store.reopen({ discussion, turn: again }, ctx);
					return engine.carry({ discussion }, ctx);
				},
				set: async (next, ctx) => {
					checkChair(next);
					await setup.update(() => next, ctx);
					return next;
				},
				remove: async ({ discussion }, ctx) => {
					await own(discussion, ctx);
					await engine.stop({ discussion }, ctx);
					await store.remove({ discussion }, ctx);
					// Its answer may have been the newest.
					return engine.show({ council }, ctx);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			checkChair(input);
			await SetupValue.start(thing, input, ctx);
		},
		deleted: async (council, ctx) => {
			const store = await ctx.get(CouncilStore, {});
			const engine = await ctx.get(Engine, {});
			for (const { discussion, state } of await store.rows({ council }, ctx))
				if (state === "running") await engine.stop({ discussion }, ctx);
			await store.forget({ council }, ctx);
		},
	});
});

const modelOf = (members: Setup["members"], chair: Chair): ModelChoice =>
	chair.kind === "model" ? chair.model : (members[chair.member] ?? members[0]!).model;

const sat = (model: ModelChoice, role: string, { name, provider, kind }: Look): Member => ({
	...{ model, role, name, provider, kind },
});

function checkChair({ members, chair }: Setup): void {
	if (chair.kind === "model" || chair.member < members.length) return;
	throw invalid("args", "council: who sums up is none of its members", {
		message: messages.message("needChair"),
	});
}

async function looks(council: CouncilId, choices: readonly ModelChoice[], root: Root): Promise<Look[]> {
	const { workspace } = await root.get(ThingPlace, { thing: council });
	const place = await until(workspace, () => true, root);
	const list = await root.get(SessionModels, { workspace: place, agents: "new" });
	await until(list.complete, (complete) => complete, root);
	const rows: readonly ProviderRows[] = await list.list!({}, root);
	const things = await root.get(Things, {});
	return Promise.all(
		choices.map(async ({ provider, model }): Promise<Look> => {
			const row = rows.find((each) => each.provider === provider);
			const info = row?.models.find((each) => each.model === model);
			const kind = (await things.kindOf({ thing: provider }, root)) ?? ("" as KindName);
			if (row === undefined || info === undefined || !isTextOnly(kind))
				return { name: info?.name ?? model, provider: row?.name ?? "", kind, there: false, price: null };
			const { input, output } = info.cost;
			const price = input === 0 && output === 0 ? null : { input, output };
			return { name: info.name, provider: row.name, kind, there: true, price };
		}),
	);
}
