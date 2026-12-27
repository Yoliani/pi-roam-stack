// The one way a call reaches a service: who calls, what the rules say, a person's yes where they ask for it, the call
// itself, and its line in the log. Whatever goes wrong before the call goes out, nothing goes out.
import { createHash } from "node:crypto";
import {
	type Context,
	epochNow,
	invalid,
	isChordError,
	type PersonId,
	type RequestId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import type { About } from "../about.ts";
import type { AccountId, CallId, Line, Outcome } from "../activity.ts";
import type { CallArgs, Caller, CallRound, ConnectionsId, ServiceRound } from "../contract.ts";
import { isRecord } from "../json.ts";
import type { Mail } from "../mail.ts";
import type { Card } from "../pack.ts";
import { same } from "../requests.ts";
import {
	type ActionKind,
	type Decision,
	decide,
	decideTool,
	type Rules,
	type ToolNow,
	type ToolRules,
} from "../rules.ts";
import { kindOf, type ServiceId } from "../services.ts";
import type { OpenLine } from "./log.ts";
import { GoogleError, Unclear } from "./mcp.ts";

export interface Way {
	readonly connections: ConnectionsId;
	/** The account the call is for, and whose it is alone, `""` for a shared one. */
	readonly account: AccountId;
	readonly owner: PersonId | "";
	/** As a person reads it. */
	readonly name: string;
	/** Whether the caller may use the account now. Asked again right before the call goes out. */
	may(context: Context): Promise<boolean>;
	rules(): Rules;
	/** The rules for added services' tools, and such a tool as its service lists it now. */
	toolRules(): ToolRules;
	tool(service: ServiceId, name: string, context: Context): Promise<ToolNow | undefined>;
	readonly log: {
		read(args: { line: CallId }, context: Context): Promise<OpenLine | null>;
		begin(row: OpenLine, context: Context): Promise<unknown>;
		move(
			args: { line: CallId; from: Outcome; to: Outcome; approved?: boolean } & Partial<Decision>,
			context: Context,
		): Promise<boolean>;
	};
	/** How the request a person was asked with ended (`RequestOutcomeOf`). */
	settled(request: RequestId, context: Context): Promise<Settled>;
	/** Sends the call to the service. Nothing else in this plugin may. */
	send(
		call: Pick<CallArgs, "service" | "tool" | "arguments" | "answers"> & {
			readonly line: CallId;
			readonly mark: string;
		},
		signal?: AbortSignal,
	): Promise<ServiceRound>;
	/** The mail a call would send now. It only reads, and throws where a person couldn't see all of it. */
	mail(call: CallArgs, read: Read, context: Context): Promise<Mail>;
	/** How a person is shown a call of an added service. */
	card(call: CallArgs): Card | undefined;
	/** Which mail or file a call to a built-in service is about, as far as it is known. */
	about(call: CallArgs): About | undefined;
	/** Lets go of a call that waits at the service for an answer that won't come. */
	drop(line: CallId): void;
}

/** Reads one thing at the service, for the card: `undefined` when it asks something first. */
export type Read = (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown> | undefined>;

export type Settled =
	| { readonly kind: "open" | "gone" | "expired" | "closed" }
	| { readonly kind: "declined"; readonly by: string }
	| { readonly kind: "resolved"; readonly result: unknown; readonly answers: readonly { readonly person: string }[] };

/** Whether the answer, a yes or a no, came from `owner` alone, for an account that is theirs. */
const isFrom = (settled: Settled, owner: PersonId | ""): boolean =>
	owner === "" ||
	(settled.kind === "declined" && settled.by === owner) ||
	(settled.kind === "resolved" &&
		settled.answers.length > 0 &&
		settled.answers.every(({ person }) => person === owner));

/** Whether what a person said yes to is this very call, shown as it is or as the server shows it now. */
const isYes = (
	settled: Settled,
	line: CallId,
	{ arguments: args, service, tool }: CallArgs,
	account: string,
	mail?: Mail,
	card?: Card,
	about?: About,
): boolean => {
	if (settled.kind !== "resolved") return false;
	const whole = {
		service,
		account,
		tool,
		arguments: args,
		line,
		...(mail ? { mail } : {}),
		...(about ? { about } : {}),
	};
	return [{ yes: whole }, ...(card ? [{ yes: { ...whole, card } }] : [])].some(
		(yes) => same(settled.result) === same(yes),
	);
};

/** What the answered question said the call is about: the fingerprint tells whether it came from here. */
const toldIn = (settled: Settled): About | undefined => {
	const yes = settled.kind === "resolved" && isRecord(settled.result) ? settled.result.yes : undefined;
	return isRecord(yes) ? (yes.about as About | undefined) : undefined;
};

const OTHERS: Decision = { rule: "never", by: "others" };

/** The same for the same call only: the line's id keeps two equal calls apart. */
const fingerprint = (line: CallId, by: Caller, account: AccountId, { arguments: args, service, tool }: CallArgs) =>
	createHash("sha256")
		.update(same([line, by.who, by.id, by.session, account, service, tool, args]))
		.digest("hex");

/**
 * The call's fingerprint with that of what was shown with it behind: a draft can change while a person thinks, and what
 * Pi knows of a mail is gone after a restart.
 */
const stamped = (call: string, line: CallId, shown: Mail | About | undefined) =>
	shown
		? `${call}.${createHash("sha256")
				.update(same([line, shown]))
				.digest("hex")}`
		: call;

/** An answer that says it failed, in words that leave open whether the mail is out. */
const leavesOpen = (result: Record<string, unknown>) =>
	result.isError === true &&
	/deadline|time[ds]?[ -]?out|unavailable|internal|backend/i.test(JSON.stringify(result.content ?? ""));

/** Whether the person said no to what the service asked. */
const saidNo = ({ answers }: CallArgs) =>
	Object.values(answers?.inputResponses ?? {}).some(({ action, content }) => {
		const chosen = typeof content === "object" && content !== null ? Object.values(content) : [];
		return action !== "accept" || chosen.some((choice) => typeof choice === "string" && choice.startsWith("DENY"));
	});

export async function callThrough(way: Way, by: Caller, call: CallArgs, context: Context): Promise<CallRound> {
	const { log } = way;
	const line = call.line ?? (uuidv7() as CallId);
	const known = call.line ? await log.read({ line }, context) : undefined;
	const mine = await way.may(context);
	// Whoever may not use the account doesn't learn what is there.
	const added = !mine ? undefined : await way.tool(call.service, call.tool, context);
	const kind: ActionKind | undefined = added ? "tool" : kindOf(call.service, call.tool);
	const print = fingerprint(line, by, way.account, call);
	if (
		known !== undefined &&
		(known === null || known.connections !== way.connections || known.call.split(".")[0] !== print)
	)
		throw invalid("args", "connections: this answer belongs to another call");
	// Cut off while the mail was going out, by a restart for one: it never goes out a second time.
	if (
		known &&
		kind === "send" &&
		(known.outcome === "running" || known.outcome === "unclear" || known.outcome === "done")
	)
		return { kind: "unclear" };

	const ruled = (): Decision =>
		added
			? decideTool(way.toolRules(), call.service, added, by.limits)
			: kind
				? decide(way.rules(), call.service, kind, by.limits)
				: { rule: "never", by: "pi" };
	let decision: Decision = mine ? ruled() : OTHERS;
	let mail: Mail | undefined;
	let about: About | undefined;
	/** Writes how far the call is. A line that isn't where it should be stops the call. */
	const mark = async (to: Outcome, approved = known?.approved ?? false) => {
		if (known) {
			if (!(await log.move({ line, from: known.outcome, to, approved, ...decision }, context)))
				throw invalid("args", "connections: this call is over");
			return;
		}
		const row: Line = {
			line,
			at: epochNow(),
			who: by.who,
			id: by.id,
			session: by.session,
			service: call.service,
			account: way.account,
			// Not the name itself: an agent can make one up and say anything in it.
			tool: kind ? call.tool : "",
			kind: kind ?? "",
			...decision,
			outcome: to,
		};
		const open = to === "asked" || to === "running";
		await log.begin(
			{
				...row,
				connections: way.connections,
				owner: way.owner,
				call: open ? stamped(print, line, mail ?? about) : "",
				approved,
			},
			context,
		);
	};

	const alone = async () => {
		way.drop(line);
		await mark("refused");
		return { kind: "refused", why: "others" } as const;
	};
	if (known && known.outcome !== "asked" && known.outcome !== "service")
		throw invalid("args", "connections: this call is over");
	if (!mine) return alone();
	if (known?.outcome === "service" && !call.answers) {
		way.drop(line);
		await mark("unanswered");
		return { kind: "refused", why: "unanswered" };
	}
	if (decision.rule === "never") {
		if (known) way.drop(line);
		await mark("refused");
		if (!kind) throw invalid("args", `connections: agents can't use ${call.tool}`);
		return { kind: "refused", why: "rule" };
	}
	if (call.byDefault && kind !== "read" && !added?.reads) return { kind: "refused", why: "account" };
	if (way.owner !== "" && call.answers) {
		const answered = call.answeredIn ? await way.settled(call.answeredIn, context) : undefined;
		if (!answered || !isFrom(answered, way.owner))
			throw invalid("args", "connections: only the account's owner answers for it");
	}
	if (kind === "send") {
		const read: Read = async (tool, args) => {
			if (kindOf(call.service, tool) !== "read") throw new Error("Only reading is for the card");
			const out = { service: call.service, tool, arguments: args, line, mark: "" };
			const round = await way.send(out, context.abortSignal);
			return round.kind === "complete" ? round.result : undefined;
		};
		try {
			mail = await way.mail(call, read, context);
		} catch (error) {
			await mark("failed");
			throw error;
		}
		if (known && known.call !== stamped(print, line, mail)) {
			await mark("changed");
			return { kind: "refused", why: "changed" };
		}
	}
	let approved = known?.approved ?? false;
	const card = added ? way.card(call) : undefined;
	// A question that is out keeps the name it was asked with.
	const named = mail || added ? undefined : way.about(call);
	if (!known || known.call === stamped(print, line, named)) about = named;
	const shown = { ...(mail ? { mail } : {}), ...(card ? { card } : {}), ...(about ? { about } : {}) };
	if (decision.rule === "ask" && !approved) {
		if (!call.approval) {
			if (known?.outcome !== "asked") await mark("asked");
			return { kind: "ask", line, ...shown };
		}
		const settled = await way.settled(call.approval, context);
		if (settled.kind === "open") return { kind: "ask", line, ...shown };
		if (!mail && !added) about = toldIn(settled);
		const asShown = known?.call === stamped(print, line, mail ?? about);
		if (!asShown || !isYes(settled, line, call, way.name, mail, card, about) || !isFrom(settled, way.owner)) {
			const why = settled.kind === "declined" ? "declined" : "unanswered";
			await mark(why);
			return { kind: "refused", why };
		}
		approved = true;
	}
	// Someone may have come in while this was read, or while the person was asked.
	if (!(await way.may(context))) {
		decision = OTHERS;
		return alone();
	}
	// Switched off meanwhile: reading a draft for the card can take a while.
	const latest = ruled();
	if (latest.rule === "never") {
		decision = latest;
		way.drop(line);
		await mark("refused");
		return { kind: "refused", why: "rule" };
	}

	await mark("running", approved);
	const { answers, arguments: args, service, tool } = call;
	const end = (to: Outcome) =>
		// The call is out already: a log that can't be written now doesn't take its answer away.
		log
			.move({ line, from: "running", to }, context)
			.catch(() => false);
	let round: ServiceRound;
	if (!(await way.may(context))) {
		way.drop(line);
		await log.move({ line, from: "running", to: "refused", ...OTHERS }, context);
		return { kind: "refused", why: "others" };
	}
	try {
		round = await way.send(
			{ service, tool, arguments: args, ...(answers ? { answers } : {}), line, mark: added?.mark ?? "" },
			context.abortSignal,
		);
	} catch (error) {
		if (error instanceof Unclear) {
			await end("unclear");
			return { kind: "unclear" };
		}
		await end("failed");
		// Whoever called has to know for certain that it isn't out.
		if (kind === "send" && !isChordError(error, "invalid"))
			throw invalid(
				"args",
				`connections: this mail wasn't sent. ${error instanceof GoogleError ? error.message : "Gmail can't be reached right now"}`,
			);
		throw error;
	}
	if (round.kind === "input") {
		await end("service");
		return { ...round, line };
	}
	if (kind === "send" && !saidNo(call) && leavesOpen(round.result)) {
		await end("unclear");
		return { kind: "unclear" };
	}
	await end(saidNo(call) ? "declined" : round.result.isError === true ? "failed" : "done");
	return round;
}
