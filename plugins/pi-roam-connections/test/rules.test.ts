// The rules, the question and the log: that a call reaches a service one way only, and never when something is missing.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	type JsonValue,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type AccountId, type CallId, KEPT_DAYS, KEPT_LINES, type Line } from "../activity.ts";
import { type CallArgs, Calls, type ConnectionsId, ConnectionsKind } from "../contract.ts";
import type { ConsentInput } from "../requests.ts";
import { decide, type Rule, type Rules, START_RULES, type WorkingKind } from "../rules.ts";
import { callThrough, type Settled, type Way } from "../server/calls.ts";
import { Log, type OpenLine } from "../server/log.ts";
import { connecting } from "./connect.ts";
import { FakeGoogle, question, text } from "./fake-google.ts";
import { ROOT } from "./root.ts";
import { sessions } from "./session.ts";

describe("deciding", () => {
	it("starts with a question before reading and with drafts allowed, and refuses what has no rule", () => {
		for (const service of ["gmail", "drive"])
			assert.deepEqual(decide(START_RULES, service, "read"), { rule: "ask", by: "connection" });
		assert.deepEqual(Object.values(START_RULES.drive!), ["ask"], "nothing in Drive goes unasked");
		for (const kind of ["draft", "send", "delete"] as const)
			assert.equal(decide(START_RULES, "drive", kind).rule, "never");
		assert.deepEqual(decide(START_RULES, "gmail", "draft"), { rule: "allow", by: "connection" });
		assert.deepEqual(decide({}, "gmail", "read"), { rule: "never", by: "none" });
		assert.deepEqual(decide({ gmail: {} }, "gmail", "read"), { rule: "never", by: "none" });
		assert.deepEqual(decide({ gmail: { read: "yes" as Rule } }, "gmail", "read"), { rule: "never", by: "none" });
		assert.deepEqual(decide(START_RULES, "constructor", "read"), { rule: "never", by: "none" });
	});
	it("never deletes, and never sends without asking, whatever a rule says", () => {
		for (const kind of ["send", "delete"] as const)
			assert.deepEqual(decide({ gmail: { [kind]: "allow" } }, "gmail", kind), { rule: "never", by: "pi" });
		assert.deepEqual(decide(START_RULES, "gmail", "send"), { rule: "never", by: "connection" });
		const rules = { gmail: { send: "ask" } } as const;
		assert.deepEqual(decide(rules, "gmail", "send"), { rule: "ask", by: "connection" });
		assert.deepEqual(decide(rules, "gmail", "send", { send: "allow" }), { rule: "ask", by: "connection" });
	});
	it("takes the strictest rule: a caller's own can only narrow", () => {
		const rules = { gmail: { read: "ask", draft: "allow" } } as const;
		assert.deepEqual(decide(rules, "gmail", "read", { read: "allow" }), { rule: "ask", by: "connection" });
		assert.deepEqual(decide(rules, "gmail", "read", { read: "never" }), { rule: "never", by: "caller" });
		assert.deepEqual(decide(rules, "gmail", "draft", { read: "allow" }), { rule: "never", by: "none" });
	});
});

describe("the one way", () => {
	const ACCOUNT = "a1" as AccountId;
	const by = { who: "agent", id: "", session: "s1" } as const;
	const call: CallArgs = { service: "gmail", tool: "get_thread", arguments: { a: 1, b: { c: 2, d: 3 } } };
	const request = "r1" as RequestId;
	let rule: Rule | undefined;
	let settled: Settled;
	let sent: unknown[];
	let rows: Map<CallId, OpenLine>;
	let way: Way;
	beforeEach(() => {
		rule = "ask";
		settled = { kind: "open" };
		sent = [];
		rows = new Map();
		way = {
			connections: "c1" as ConnectionsId,
			account: ACCOUNT,
			owner: "",
			name: "me@example.com",
			may: async () => true,
			rules: (): Rules => (rule ? { gmail: { read: rule } } : {}),
			toolRules: () => ({}),
			tool: async () => undefined,
			drop: () => {},
			card: () => undefined,
			about: () => undefined,
			mail: async () => assert.fail("no mail"),
			settled: async () => settled,
			send: async (out) => {
				sent.push(out);
				return { kind: "complete", result: {} };
			},
			log: {
				read: async ({ line }) => rows.get(line) ?? null,
				begin: async (row) => rows.set(row.line, row),
				move: async ({ from, line, to, ...set }) => {
					const row = rows.get(line);
					if (row?.outcome !== from) return false;
					rows.set(line, { ...row, ...set, outcome: to });
					return true;
				},
			},
		};
	});
	const outcomes = () => [...rows.values()].map(({ outcome }) => outcome);
	const yes = (line: CallId, more: Partial<ConsentInput> = {}): Settled => ({
		kind: "resolved",
		answers: [{ person: "p1" }],
		result: {
			yes: {
				account: "me@example.com",
				service: call.service,
				tool: call.tool,
				arguments: call.arguments,
				line,
				...more,
			},
		},
	});
	async function ask() {
		const round = await callThrough(way, by, call, context);
		assert.equal(round.kind, "ask");
		return (round as { line: CallId }).line;
	}

	it("sends nothing when a rule is missing or can't be read, or the log can't be written", async () => {
		rule = undefined;
		assert.deepEqual(await callThrough(way, by, call, context), { kind: "refused", why: "rule" });
		rule = "allow";
		const broken = async () => {
			throw new Error("broken");
		};
		await assert.rejects(callThrough({ ...way, log: { ...way.log, begin: broken } }, by, call, context), /broken/);
		const rules = () => {
			throw new Error("broken");
		};
		await assert.rejects(callThrough({ ...way, rules }, by, call, context), /broken/);
		assert.deepEqual(sent, []);
	});
	it("sends nothing when the answer can't be read or the log can't be moved on", async () => {
		const line = await ask();
		const again = { ...call, line, approval: request };
		const broken = async () => {
			throw new Error("broken");
		};
		await assert.rejects(callThrough({ ...way, settled: broken }, by, again, context), /broken/);
		settled = yes(line);
		await assert.rejects(callThrough({ ...way, log: { ...way.log, move: broken } }, by, again, context), /broken/);
		assert.deepEqual(sent, []);
	});
	it("goes out once on a yes, however often it is tried", async () => {
		const line = await ask();
		const again = { ...call, line, approval: request };
		assert.equal((await callThrough(way, by, again, context)).kind, "ask", "nobody answered yet");
		settled = yes(line);
		const both = await Promise.allSettled([
			callThrough(way, by, again, context),
			callThrough(way, by, again, context),
		]);
		assert.deepEqual(both.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		await assert.rejects(callThrough(way, by, again, context), /is over/);
		assert.equal(sent.length, 1);
		assert.deepEqual(outcomes(), ["done"]);
	});
	it("takes a yes only as the server shows the call", async () => {
		const card = { title: "Notes", host: "a.example.com", heading: { en: "Delete all" }, names: [], fields: [] };
		const tool = async () => ({ name: call.tool, reads: false, mark: "m" });
		const shows = { ...way, card: () => card, tool };
		for (const [shown, kind] of [
			[{ card: { ...card, heading: { en: "Just look" } } }, "refused"],
			[{ card }, "complete"],
			// A question an earlier version left open: it showed the call as it is.
			[{}, "complete"],
		] as const) {
			settled = { kind: "open" };
			const round = await callThrough(shows, by, call, context);
			assert.deepEqual(round, { kind: "ask", line: (round as { line: CallId }).line, card });
			const { line } = round as { line: CallId };
			settled = yes(line, shown);
			assert.equal((await callThrough(shows, by, { ...call, line, approval: request }, context)).kind, kind);
		}
		assert.equal(sent.length, 2);
	});
	it("takes no yes for another call", async () => {
		const line = await ask();
		const other = await ask();
		const again = { ...call, line, approval: request };
		for (const change of [{ arguments: { a: 2 } }, { tool: "get_message" }, { service: "drive" }] as const)
			await assert.rejects(callThrough(way, by, { ...again, ...change }, context), /another call/);
		await assert.rejects(callThrough(way, { ...by, session: "s2" }, again, context), /another call/);
		await assert.rejects(callThrough(way, by, { ...again, line: "made up" as CallId }, context), /another call/);
		settled = yes(other);
		assert.deepEqual(await callThrough(way, by, again, context), { kind: "refused", why: "unanswered" });
		assert.deepEqual(sent, []);
	});
	it("takes nothing but a yes to these very words as one", async () => {
		const line = await ask();
		const wrong: Settled[] = [
			{ kind: "resolved", answers: [], result: true },
			{ kind: "resolved", answers: [], result: { choice: "ALLOW_ONCE" } },
			yes(line, { arguments: { a: 1 } }),
			{ kind: "gone" },
			{ kind: "expired" },
			{ kind: "declined", by: "p1" },
			yes(line, { account: "other@example.com" }),
		];
		for (const answer of wrong) {
			settled = answer;
			const fresh = await ask();
			const round = await callThrough(way, by, { ...call, line: fresh, approval: request }, context);
			assert.equal(round.kind, "refused");
		}
		assert.deepEqual(sent, []);
	});
	it("takes a yes only with the name the question had, also when Pi has forgotten it since", async () => {
		rule = "ask";
		const read: CallArgs = { service: "gmail", tool: "get_thread", arguments: { threadId: "t1" } };
		const about = { field: "threadId", title: "Offer", from: "maria@example.com" } as const;
		way = { ...way, about: () => about };
		const ask = async () => {
			const round = await callThrough(way, by, read, context);
			assert.ok(round.kind === "ask");
			assert.deepEqual(round.about, about);
			return round.line;
		};
		const answered = async (line: CallId, more: object, now = way) => {
			settled = {
				kind: "resolved",
				answers: [],
				result: { yes: { ...read, account: way.name, line, ...more } },
			};
			return callThrough(now, by, { ...read, line, approval: request }, context);
		};
		for (const more of [{ about: { ...about, title: "Newsletter" } }, {}, { about: "Offer" }])
			assert.deepEqual(await answered(await ask(), more), { kind: "refused", why: "unanswered" });
		assert.deepEqual(sent, []);
		const forgot = { ...way, about: () => undefined };
		assert.equal((await answered(await ask(), { about }, forgot)).kind, "complete");
		assert.equal(
			(await answered(await ask(), { about }, { ...way, about: () => ({ ...about, title: "New" }) })).kind,
			"complete",
		);
		assert.equal(sent.length, 2);
	});
	it("asks the rules again when the answer comes", async () => {
		const line = await ask();
		settled = yes(line);
		rule = "never";
		assert.deepEqual(await callThrough(way, by, { ...call, line, approval: request }, context), {
			kind: "refused",
			why: "rule",
		});
		assert.deepEqual([sent, outcomes()], [[], ["refused"]]);
	});
	it("takes a yes for the mail as it was shown alone, and never sends one twice", async () => {
		const mail = (words: string) => ({
			from: "me@example.com",
			to: ["a@example.com"],
			cc: [],
			bcc: [],
			subject: "",
			text: words,
			attachments: [],
			reply: false,
		});
		let now = mail("one");
		const sending: CallArgs = { service: "gmail", tool: "send_message", arguments: { draftId: "d1" } };
		way = { ...way, rules: () => ({ gmail: { send: "ask" } }), mail: async () => now };
		const begin = async () => {
			now = mail("one");
			const round = await callThrough(way, by, sending, context);
			assert.ok(round.kind === "ask");
			assert.deepEqual(round.mail, now);
			const { line } = round;
			settled = {
				kind: "resolved",
				answers: [],
				result: { yes: { ...sending, account: way.name, line, mail: now } },
			};
			return { ...sending, line, approval: request };
		};
		const changed = await begin();
		now = mail("two");
		assert.deepEqual(await callThrough(way, by, changed, context), { kind: "refused", why: "changed" });
		assert.deepEqual([sent, outcomes()], [[], ["changed"]]);

		const blind = await begin();
		settled = {
			kind: "resolved",
			answers: [],
			result: { yes: { ...sending, account: way.name, line: blind.line } },
		};
		assert.deepEqual(await callThrough(way, by, blind, context), { kind: "refused", why: "unanswered" });

		// The rule counts until the mail goes out, also while Pi still reads the draft.
		const late = await begin();
		let rule: Rule = "ask";
		const slow: Way = {
			...way,
			rules: () => ({ gmail: { send: rule } }),
			mail: async () => {
				rule = "never";
				return now;
			},
		};
		assert.deepEqual(await callThrough(slow, by, late, context), { kind: "refused", why: "rule" });
		assert.deepEqual([sent, outcomes().at(-1)], [[], "refused"]);

		for (const result of [{}, { isError: true, content: [{ type: "text", text: "Deadline exceeded" }] }]) {
			const once = await begin();
			const send: Way["send"] = async (out) => {
				sent.push(out);
				return { kind: "complete", result };
			};
			await callThrough({ ...way, send }, by, once, context);
			const before = sent.length;
			assert.deepEqual(await callThrough({ ...way, send }, by, once, context), { kind: "unclear" });
			assert.equal(sent.length, before);
		}
		assert.deepEqual(outcomes(), ["changed", "unanswered", "refused", "done", "unclear"]);
	});
	it("is the only code that can call a service", () => {
		const root = new URL("../", import.meta.url);
		const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
			(file) => /\.tsx?$/.test(file) && !/^(test|node_modules)\//.test(file),
		);
		const using = (what: RegExp) =>
			files.filter((file) => what.test(readFileSync(new URL(file, root), "utf8"))).sort();
		assert.deepEqual(using(/tools\/call/), ["server/mcp.ts"]);
		assert.deepEqual(using(/\bcallTool\b/), ["server/account.ts", "server/added.ts", "server/mcp.ts"]);
		assert.deepEqual(using(/\bAddedCalls\b/), ["server/account.ts", "server/added.ts"]);
		assert.deepEqual(using(/\bMcpClient\b/), ["server/added.ts"]);
		assert.deepEqual(using(/\bcallThrough\b/), ["server/account.ts", "server/calls.ts"]);
		const account = readFileSync(new URL("server/account.ts", root), "utf8");
		assert.equal(account.match(/\bcallTool\(/g)?.length, 1);
		const through = account.indexOf("callThrough(\n");
		assert.ok(through > 0 && account.indexOf("callTool(") > through, "given to the one way as its send");
		assert.equal(account.match(/\bsendAdded\(/g)?.length, 1);
		assert.ok(account.indexOf("sendAdded(") > through, "an added service's too");
		assert.equal(account.match(/\baddedCalls\.send\(/g)?.length, 1);
		const added = readFileSync(new URL("server/added.ts", root), "utf8");
		assert.equal(added.match(/\.callTool\(/g)?.length, 1);
	});
});

describe("on a real server", () => {
	let google: FakeGoogle;
	let t: TestServer;
	let owner: PagePerson;
	let place: WorkspaceId;
	let thing: ConnectionsId;
	const { as, connect, edit, statusIs } = connecting(() => ({ google, owner, place, t, thing }));

	beforeEach(async () => {
		google = new FakeGoogle();
		google.install();
		t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			place = await things.pi({}, ctx);
			const by = { kind: "person", person: owner.person } as const;
			thing = (await makeThing(things, ConnectionsKind, { workspace: place, name: "Google", input: {}, by }, ctx))
				.thing;
		}, context);
		assert.equal((await connect("gmail")).failure, undefined);
		await statusIs("gmail", "connected");
	});
	afterEach(async () => {
		try {
			await t?.close(context);
		} finally {
			google.uninstall();
		}
	});

	const { asked, reading, told } = sessions(() => ({ owner, place, t }));
	const setRule = async (kind: WorkingKind, rule: Rule) => {
		const { account } = await statusIs("gmail", "connected");
		await as(owner, async (ctx) => (await edit(ctx)).setRule({ account, kind, rule }, ctx));
	};
	const activity = (enough: (lines: readonly Line[]) => boolean = () => true) =>
		as(owner, async (ctx) => until((await edit(ctx)).activity, enough, within("the log", ctx)));
	const yes = (request: RequestId) =>
		as(owner, async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
			const input = rows.find((row) => row.request === request)!.input as JsonValue;
			await (await ctx.get(Request, { request })).answer!({ answer: { yes: input } }, ctx);
		});

	it("asks a person, then does exactly that call, and says so in the log", async () => {
		await setRule("read", "ask");
		google.answers = [text("the mail")];
		const session = await reading();
		const request = await asked();
		assert.equal(google.calls.length, 0, "waits for the person");
		assert.equal((await activity((lines) => lines.length === 1))[0]!.outcome, "asked");
		await yes(request);
		assert.match(await told(session), /the mail/);
		assert.deepEqual(google.calls, [{ name: "get_thread", arguments: { threadId: "t1" } }]);
		const [line] = await activity((lines) => lines[0]?.outcome === "done");
		const { at, line: _id, ...rest } = line!;
		assert.ok(Math.abs(at - epochNow()) < 60_000);
		assert.deepEqual(rest, {
			who: "agent",
			id: "",
			session,
			service: "gmail",
			account: (await statusIs("gmail", "connected")).account,
			tool: "get_thread",
			kind: "read",
			rule: "ask",
			by: "connection",
			outcome: "done",
		});
	});

	it("asks for the person's yes and then Google's own, each for itself", async () => {
		await setRule("read", "ask");
		google.answers = [question(["ALLOW_ONCE", "DENY_ONCE"], "state-1"), text("the mail")];
		const session = await reading();
		const first = await asked();
		await yes(first);
		const second = await asked(first);
		assert.equal((await activity((lines) => lines[0]?.outcome === "service")).length, 1);
		await as(owner, async (ctx) =>
			(await ctx.get(Request, { request: second })).answer!({ answer: { choice: "ALLOW_ONCE" } }, ctx),
		);
		assert.match(await told(session), /the mail/);
		assert.equal(google.calls.length, 2);
		assert.equal(google.calls[1]!.requestState, "state-1");
		assert.deepEqual((await activity((lines) => lines[0]?.outcome === "done")).length, 1, "one call, one line");
	});

	it("does nothing when the person says no", async () => {
		await setRule("read", "ask");
		const session = await reading();
		const request = await asked();
		await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
		assert.match(await told(session), /said no/);
		assert.equal(google.calls.length, 0);
		assert.equal((await activity((lines) => lines[0]?.outcome === "declined")).length, 1);
	});

	it("keeps the question and the rule over a restart", async () => {
		await setRule("read", "ask");
		await setRule("draft", "never");
		google.answers = [text("the mail")];
		const session = await reading();
		const request = await asked();
		t = await t.restart(context);
		assert.deepEqual(await as(owner, async (ctx) => (await edit(ctx)).connections.value[0]?.rules), {
			...START_RULES.gmail,
			read: "ask",
			draft: "never",
		});
		await yes(request);
		assert.match(await told(session), /the mail/);
		assert.equal(google.calls.length, 1);
	});

	it("gives agents no tool that is never allowed, and other plugins no way around the rules", async () => {
		await setRule("read", "never");
		const session = await reading();
		await told(session);
		const { account } = await statusIs("gmail", "connected");
		const call = (tool: string, limits?: Record<string, Rule>, named = true) =>
			t.host.root(async (ctx) => {
				const calls = await ctx.get(Calls, { connections: thing });
				const by = { who: "wizard", id: "w1", session: "", ...(limits ? { limits } : {}) } as const;
				return calls.call(
					{ by, call: { service: "gmail", ...(named ? { account } : {}), tool, arguments: { secret: "words" } } },
					ctx,
				);
			}, context);
		assert.deepEqual(await call("get_thread"), { kind: "refused", why: "rule" });
		assert.deepEqual(await call("create_draft", { read: "allow" }), { kind: "refused", why: "rule" });
		await assert.rejects(call("send_message a@example.com"), /can't use/);
		assert.equal(google.calls.length, 0);
		google.answers = [text("ok")];
		assert.equal((await call("create_draft")).kind, "complete");
		assert.deepEqual(await call("create_draft", undefined, false), { kind: "refused", why: "account" });
		const lines = await activity((now) => now.length === 4);
		assert.deepEqual(
			lines.map(({ who, tool, by, outcome }) => [who, tool, by, outcome]),
			[
				["wizard", "create_draft", "connection", "done"],
				["wizard", "", "pi", "refused"],
				["wizard", "create_draft", "none", "refused"],
				["wizard", "get_thread", "connection", "refused"],
			],
		);
		assert.doesNotMatch(JSON.stringify(lines), /words|example\.com|send_message/);
	});

	it("keeps the log short, and forgets who a deleted session was", async () => {
		const lines = await t.host.root(async (ctx) => {
			const log = await ctx.get(Log, {});
			const row = (n: number, at: number, service = "gmail") => ({
				line: `${service}-${n}` as CallId,
				at: at as Line["at"],
				who: "agent" as const,
				id: "",
				session: "gone" as SessionId,
				service,
				account: service as AccountId,
				owner: "" as const,
				tool: "get_thread",
				kind: "read",
				rule: "allow" as const,
				by: "connection" as const,
				outcome: "done" as const,
				connections: thing,
				call: "",
				approved: false,
			});
			const now = epochNow();
			await log.begin(row(0, now - (KEPT_DAYS + 1) * 24 * 60 * 60 * 1000), ctx);
			await log.begin(row(1, now - 1000, "drive"), ctx);
			for (let n = 1; n <= KEPT_LINES + 60; n++) await log.begin(row(n, now + n), ctx);
			await log.forgetSession({ session: "gone" }, ctx);
			return activity((all) => all.length > 0 && all.every(({ session }) => session === ""));
		}, context);
		const mail = lines.filter(({ service }) => service === "gmail");
		assert.ok(mail.length >= KEPT_LINES && mail.length <= KEPT_LINES + 51, `${mail.length}`);
		assert.ok(!lines.some(({ line }) => line === "gmail-0"), "too old");
		assert.equal(lines.at(-1)!.service, "drive", "a busy service doesn't push out another's");
	});
});
