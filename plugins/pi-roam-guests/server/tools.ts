// What a guest can do through the door. Always: answer where it was called. The rest is there only while its switch is
// on, and then runs as the person the guest is, so that Pi's roles decide what it reaches.
// The wider tools are adapted from Igor Warzocha's Guests (MIT, see LICENSE).

import {
	checkValue,
	matches,
	mayMake,
	PI_WORKSPACE,
	Pi,
	Question,
	Request,
	type RequestId,
	RequestInbox,
	type RequestView,
	RolePlaces,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	withTicks,
	wordsOf,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ANSWER, ANSWER_MAX, CAPTAINS, LETTER_MAX, TELL, talk } from "../agent-text.ts";
import { ChatWorker, type May } from "../contract.ts";
import type { GuestsContext } from "../plugin.ts";
import type { Guest } from "../state.ts";
import { isLive, mayIn, placeOf } from "./access.ts";
import type { Reply } from "./mcp.ts";

type Property = { readonly description?: string } & (
	| { readonly type: "string"; readonly maxLength: number }
	| { readonly type: "integer"; readonly minimum: number }
);
export type Tool = {
	readonly name: string;
	readonly description: string;
	readonly annotations: { readonly readOnlyHint: boolean };
	readonly inputSchema: {
		readonly type: "object";
		readonly properties: Readonly<Record<string, Property>>;
		readonly required: readonly string[];
		readonly additionalProperties: false;
	};
};

const id: Property = { type: "string", maxLength: 200 };
const text: Property = { type: "string", maxLength: ANSWER_MAX };

function tool(
	name: string,
	description: string,
	properties: Record<string, Property>,
	{ optional = [], reads = false }: { readonly optional?: readonly string[]; readonly reads?: boolean } = {},
): Tool {
	const required = Object.keys(properties).filter((each) => !optional.includes(each));
	const inputSchema = { type: "object", properties, required, additionalProperties: false } as const;
	return { name, description, annotations: { readOnlyHint: reads }, inputSchema };
}

const TOOLS: readonly { readonly needs?: keyof May | "writes"; readonly tool: Tool }[] = [
	{
		tool: tool(
			ANSWER,
			"Answers in the Pi Roam chat you were called into, under your name. call: as the call gave it. text: Markdown. Everybody in that chat reads it; nothing to add: don't answer",
			{ call: id, text },
		),
	},
	{
		needs: "writes",
		tool: tool(
			CAPTAINS,
			"The captains you may write to: what to name each by, its name and what it is for",
			{},
			{ reads: true },
		),
	},
	{
		needs: "writes",
		tool: tool(
			TELL,
			`Writes to a captain, an agent on Pi Roam with a chat of its own, under your name. captain: from ${CAPTAINS}. It reads your message as information, asks its person before it does what you want, and may answer once: you are called then`,
			{ captain: id, text: { type: "string", maxLength: LETTER_MAX } },
		),
	},
	{
		needs: "chats",
		tool: tool(
			"pi_chats",
			"The chats of your project, the latest first",
			{ query: { ...id, description: "Words of a chat's name" } },
			{ optional: ["query"], reads: true },
		),
	},
	{
		needs: "chats",
		tool: tool(
			"pi_read",
			"The last things said in a chat. before: older than that number",
			{ chat: id, before: { type: "integer", minimum: 1 } },
			{ optional: ["before"], reads: true },
		),
	},
	{ needs: "chats", tool: tool("pi_write", "Writes in a chat of your project, under your name", { chat: id, text }) },
	{
		needs: "start",
		tool: tool(
			"pi_start",
			"Starts a chat in your project with your message. People answer; no agent works on it by itself",
			{
				name: { type: "string", maxLength: 100 },
				text,
			},
		),
	},
	{
		needs: "inbox",
		tool: tool("pi_questions", "Questions of agents that wait for a person's answer", {}, { reads: true }),
	},
	{
		needs: "inbox",
		tool: tool(
			"pi_reply",
			"Answers such a question, for everybody and for good. Only with what you know your person wants. Choices: one of them, word for word",
			{ question: id, text: { type: "string", maxLength: 4_000 } },
		),
	},
];

/** `writes`: it may write to captains, and there are some here. */
export const toolsFor = (may: May, writes: boolean): readonly Tool[] => {
	const on = { ...may, writes };
	return TOOLS.flatMap(({ needs, tool }) => (needs === undefined || on[needs] ? [tool] : []));
};

/** A wide tool's visit: the guest, the server's context, and one as the person the guest is. */
export type Wide = {
	readonly guest: Guest & { readonly access: NonNullable<Guest["access"]> };
	readonly root: GuestsContext;
	readonly own: GuestsContext;
	/** Puts the guest's words into a chat; its agent gets no turn for them. */
	readonly write: (chat: SessionId, text: string) => Promise<void>;
};
type Args = Readonly<Record<string, unknown>>;

const NO_CHAT = { error: "No such chat, or not open to you. pi_chats lists them" };
const CHATS = 40;
const LINE = 4_000;

/** Checked by the door: a text where the tool takes one. */
const textOf = (args: Args, name: string) => String(args[name] ?? "").trim();

/** The chat it means, where the guest's role reaches it. */
async function chatOf({ guest, root }: Wide, args: Args, what: "read" | "send"): Promise<SessionId | undefined> {
	const chat = sessionOf(textOf(args, "chat") as never);
	const open = await mayIn(guest.access.person, what, chat, root).catch(() => false);
	return open && (await isLive(placeOf(chat), root)) ? chat : undefined;
}

async function chats({ own }: Wide, args: Args): Promise<Reply> {
	const words = wordsOf(textOf(args, "query"));
	const query = { under: PI_WORKSPACE, kind: SessionWorkspace.name, containers: false, makes: "", activity: true };
	const { list } = await own.get(RolePlaces, query);
	const { rows } = await until(list, () => true, own);
	const nameOf = ({ kind, name }: { readonly kind: string; readonly name: string }) =>
		kind === Pi.name ? "Global" : name || "Untitled";
	const found = rows
		.filter((row) => matches(nameOf(row), words))
		.toSorted((a, b) => (b.activity?.touchedAt ?? 0) - (a.activity?.touchedAt ?? 0))
		.slice(0, CHATS);
	return { text: found.map((row) => `${row.workspace} ${nameOf(row)}`).join("\n") || "No chats" };
}

async function read(visit: Wide, args: Args): Promise<Reply> {
	const chat = await chatOf(visit, args, "read");
	if (chat === undefined) return NO_CHAT;
	const before = args.before === undefined ? {} : { before: Number(args.before) };
	const lines = await (await visit.root.get(ChatWorker, { session: chat })).page(before, visit.root);
	const [first] = lines;
	return { text: first === undefined ? "Nothing there" : `${talk(lines, LINE)}\n\nOlder: before ${first.entry}` };
}

async function write(visit: Wide, args: Args): Promise<Reply> {
	const chat = await chatOf(visit, args, "send");
	if (chat === undefined) return NO_CHAT;
	await visit.write(chat, textOf(args, "text"));
	return { text: "Written" };
}

async function start(visit: Wide, args: Args): Promise<Reply> {
	const { guest, own, root } = visit;
	const { person, place } = guest.access;
	const at = await own.get(Workspace, { workspace: place });
	const makes = await until(at.state, () => true, own).then(() => at.makes?.value);
	if (makes === undefined || !mayMake(makes, SessionWorkspace) || at.makeWorkspace === undefined)
		return { error: "You can't start chats there" };
	// Not Private, which would hide it from the people of the project.
	const input = { shared: true };
	const made = await at.makeWorkspace({ kind: SessionWorkspace.name, name: textOf(args, "name"), input }, own);
	// Whoever makes a chat is its Admin. The guest stays the Editor it is everywhere in its project.
	const session = withTicks(await root.get(Workspace, { workspace: made.workspace }), "share");
	await session?.unsetRole({ party: { kind: "person", person } }, root);
	await visit.write(sessionOf(made.workspace), textOf(args, "text"));
	return { text: `Started chat ${made.workspace}` };
}

/** A question's words and choices. Undefined for anything else a person decides, such as an approval or access. */
function questionOf(view: RequestView | undefined) {
	if (view?.type !== Question.name || !view.available || !view.canAnswer || view.youAnswered) return undefined;
	if (view.expiresAt <= Date.now() || checkValue(Question.input, view.input) !== undefined) return undefined;
	return view.input as unknown as { readonly question: string; readonly choices?: readonly string[] };
}

async function questions({ own }: Wide): Promise<Reply> {
	const { rows } = await (await own.get(RequestInbox, {})).actionablePage({ limit: 50 }, own);
	const found = rows.flatMap((view) => {
		const asked = questionOf(view);
		if (asked === undefined) return [];
		return [
			[
				`Question ${view.request}${view.place && ` in ${view.place}`}`,
				asked.question,
				...(asked.choices === undefined ? [] : [`Choices: ${asked.choices.join(" | ")}`]),
			].join("\n"),
		];
	});
	return { text: found.join("\n\n") || "Nothing waits" };
}

async function reply({ own }: Wide, args: Args): Promise<Reply> {
	const held = await own.get(Request, { request: textOf(args, "question") as RequestId }).catch(() => undefined);
	const asked = questionOf(await held?.read?.({}, own).catch(() => undefined));
	const responder = held === undefined ? undefined : withTicks(held, "respond");
	if (asked === undefined || responder === undefined)
		return { error: "It no longer waits. pi_questions lists those that do" };
	const said = textOf(args, "text");
	if (asked.choices !== undefined && !asked.choices.includes(said))
		return { error: "Use one of the choices, word for word" };
	await responder.answer({ answer: { text: said } }, own);
	return { text: "Answered" };
}

export const WIDE_TOOLS: Readonly<Record<string, (visit: Wide, args: Args) => Promise<Reply>>> = {
	pi_chats: chats,
	pi_read: read,
	pi_write: write,
	pi_start: start,
	pi_questions: questions,
	pi_reply: reply,
};
