// A snooze on a real Pi over a restart, with a session's own worker and a scripted model behind what its row says: what
// needs the person while Pi was off, or once it is on again, shows the session.
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	MyMarks,
	type PiRoamPrincipal,
	RequestInbox,
	SelectionList,
	type SelectionRow,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	ids,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { SnoozedSessions } from "../selections.ts";
import { answeredOf, Snoozed, SnoozeTerms, snoozeOf } from "../snooze.ts";
import { Question } from "./other-machine/contract.ts";

const HERE = resolve(import.meta.dirname, "..");
const HOUR = 3_600_000;

it("keeps a snooze over a restart, and shows what needs the person before, meanwhile and after", async () => {
	const folder = await mkdtemp(join(tmpdir(), "machines-snooze-"));
	const plugin = join(folder, "machines");
	for (const name of await readdir(HERE))
		if (/\.(ts|tsx|css|json|md)$/.test(name) && name !== "package-lock.json")
			await cp(join(HERE, name), join(plugin, name));
	const questions = join(folder, "other-machine");
	await cp(join(HERE, "test/other-machine"), questions, { recursive: true });
	let server = await testServer({ plugins: [plugin, questions, TEST_MODEL_PROVIDER] }, context);
	try {
		const me = await owner(server, context);
		const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(act, context);
		const as = <T>(who: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			server.host.root(act, context, { principal: who });
		const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const berta = await person(server, { name: "Berta", in: [root] }, context);
		const model = {
			provider: await testModelProvider(
				server,
				{ workspace: root, by: me, name: "Scripted", script: ["Done. Shall I go on?"] },
				context,
			),
			model: ids.model("faux-1"),
			thinking: "off",
		};
		const make = (name: string, input: object) =>
			asServer(async (ctx) => {
				const made = { workspace: root, name, input, by: { kind: "person", person: me.person } };
				return sessionOf(
					(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made as never, ctx)).workspace,
				);
			});
		const say = (session: SessionId, text: string) =>
			asServer(async (ctx) => {
				const author = { kind: "person", person: me.person, name: "Ana" } as const;
				await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
			});
		/** The person's snoozed sessions, as the page's list has them. */
		const listed = (who: PiRoamPrincipal = me) =>
			as(who, async (ctx) => {
				const at = { screen: "test", selection: SnoozedSessions.name, workspace: root };
				const { rows } = await until((await ctx.get(SelectionList, at)).list, () => true, ctx);
				return new Map(rows.map((row) => [row.row as string, row as SelectionRow<WorkspaceId>]));
			});
		const asking = () =>
			as(me, async (ctx) => {
				const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 50 }, ctx);
				return new Set<string>(rows.map(({ conversation }) => conversation?.session ?? ""));
			});
		const standing = async (session: SessionId, now = Date.now()) => {
			const [rows, asks] = [await listed(), await asking()];
			const row = rows.get(session);
			if (row === undefined) return "not snoozed";
			const snooze = snoozeOf(row, asks.has(session), now);
			return snooze.kind === "back" ? snooze.why : snooze.kind;
		};
		const eventually = async (session: SessionId, wanted: string) => {
			for (let tries = 0; tries < 200; tries++) {
				if ((await standing(session)) === wanted) return;
				await new Promise((done) => setTimeout(done, 100));
			}
			assert.equal(await standing(session), wanted);
		};
		const snooze = async (session: SessionId, time: number) => {
			const row = session as string as WorkspaceId;
			const set = (mark: string, value: unknown) =>
				as(me, async (ctx) => (await ctx.get(MyMarks, {})).set({ workspace: row, row, mark, value }, ctx));
			await set(Snoozed.name, true);
			const answered = answeredOf((await listed()).get(row)!);
			await set(SnoozeTerms.name, JSON.stringify({ kind: "until", at: Date.now(), until: time, answered }));
		};

		const quiet = await make("Quiet", { model: null });
		const works = await make("Works", { model });
		const asks = await make("Asks", { model: null });
		const fails = await make("Fails", { model: null });
		const later = await make("Later", { model: null });
		await say(works, "Go");
		const answeredAt = () =>
			asServer(async (ctx) => {
				const [row] = await (await ctx.get(Things, {})).factsOf({ rows: [works] }, ctx);
				return answeredOf({ summary: (row?.summary ?? null) as Readonly<Record<string, unknown>> | null });
			});
		for (let tries = 0; (await answeredAt()) === 0 && tries < 200; tries++)
			await new Promise((done) => setTimeout(done, 100));
		for (const session of [quiet, works, asks, fails]) await snooze(session, 0);
		await snooze(later, Date.now() + HOUR);
		for (const session of [quiet, works, asks, fails, later]) assert.equal(await standing(session), "snoozed");
		assert.equal((await listed(berta)).size, 0, "nobody else has them");
		await agentAsks(server.host, asks, Question, { input: { question: "Apply it?" }, why: "To go on" }, context);
		assert.equal(await standing(asks), "asks");

		server = await server.restart(context);
		assert.equal(await standing(quiet), "snoozed");
		assert.equal(await standing(works), "snoozed");
		assert.equal(await standing(asks), "asks", "asked before the restart, and still open");
		// Its time passed while Pi was off.
		assert.equal(await standing(later), "snoozed");
		assert.equal(await standing(later, Date.now() + HOUR), "time");
		// Their workers start anew, which tells their rows again: nothing new, nobody needed.
		await say(works, "And now?");
		await eventually(works, "answer");
		await say(fails, "Go");
		await eventually(fails, "failed");
		await agentAsks(server.host, quiet, Question, { input: { question: "And here?" }, why: "To go on" }, context);
		await eventually(quiet, "asks");
	} finally {
		await server.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
