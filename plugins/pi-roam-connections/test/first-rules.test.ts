// A new account as it starts, on a real server: nothing of a mail or file goes to an agent before a person's yes, and the
// question says what it is about.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	type RequestId,
	RequestInbox,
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
import { type ConnectionsId, ConnectionsKind, Mine } from "../contract.ts";
import type { ConsentInput } from "../requests.ts";
import { decide, START_RULES } from "../rules.ts";
import { Known } from "../server/known.ts";
import { SERVICES } from "../services.ts";
import { connecting } from "./connect.ts";
import { CLIENT, FakeGoogle, text } from "./fake-google.ts";
import { ROOT } from "./root.ts";
import { sessions } from "./session.ts";

const json = (value: unknown) => text(JSON.stringify(value));
const FOUND = {
	threads: [
		{
			id: "t1",
			messages: [
				{ id: "m1", subject: "Offer", sender: "alex@example.com", date: "2026-12-01T09:00:00Z" },
				{ id: "m2", subject: "Re: Offer\u202e", sender: "maria@example.com", date: "2026-12-02T09:00:00Z" },
			],
		},
	],
};

describe("a new account", () => {
	let google: FakeGoogle;
	let t: TestServer;
	let owner: PagePerson;
	let place: WorkspaceId;
	let thing: ConnectionsId;
	const setup = () => ({ google, owner, place, t, thing });
	const { as, connect } = connecting(setup);
	const { asked, chat, says, told } = sessions(setup);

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
		for (const service of ["gmail", "drive"] as const) {
			const on = { mine: true, asItStarts: true };
			assert.equal((await connect(service, CLIENT.secret, undefined, "page", on)).failure, undefined);
		}
		await as(owner, async (ctx) => {
			const all = (await ctx.get(Mine, {})).connections;
			await until(all, (now) => now.filter((one) => one.status === "connected").length === 2, within("both", ctx));
		});
	});
	afterEach(async () => {
		try {
			await t?.close(context);
		} finally {
			google.uninstall();
		}
	});
	const inputOf = (request: RequestId) =>
		as(owner, async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
			return rows.find((row) => row.request === request)!.input as unknown as ConsentInput;
		});
	const yes = async (request: RequestId, input: ConsentInput) =>
		as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { yes: input as never } }, ctx));

	it("asks before searching and reading in Gmail and Drive, and writes a draft without asking", async () => {
		const before: string[] = [];
		for (const service of ["gmail", "drive"] as const)
			for (const [tool, kind] of Object.entries(SERVICES[service].tools)) {
				if (kind === "read") assert.equal(decide(START_RULES, service, kind).rule, "ask", tool);
				// Those the tests' Google has.
				if (!["search_threads", "get_thread", "search_files", "read_file_content"].includes(tool)) continue;
				const session = await chat(owner, false, `return await tools.mcp__edgardo_${service}__${tool}({});`);
				await says(owner, session);
				const request = await asked(...before);
				before.push(request);
				assert.equal((await inputOf(request)).tool, tool);
			}
		assert.equal(before.length, 4);
		assert.equal(google.calls.length, 0);
		const draft = `return await tools.mcp__edgardo_gmail__create_draft({ account: "me@example.com", body: "Hi" });`;
		const session = await chat(owner, false, draft);
		await says(owner, session);
		await told(session, owner);
		assert.deepEqual(
			google.calls.map(({ name }) => name),
			["create_draft"],
		);
	});

	it("names the conversation from the search before it, also when Pi restarts before the yes", async () => {
		const search = `return await tools.mcp__edgardo_gmail__search_threads({ query: "from:maria" });`;
		const read = `return await tools.mcp__edgardo_gmail__get_thread({ threadId: "t1" });`;
		google.answers = [json(FOUND), text("the mail")];
		const session = await chat(owner, false, search, read);
		await says(owner, session);
		const first = await asked();
		const searching = await inputOf(first);
		assert.deepEqual([searching.arguments, searching.about], [{ query: "from:maria" }, undefined]);
		await yes(first, searching);
		await told(session, owner);
		await says(owner, session);
		const second = await asked(first);
		const reading = await inputOf(second);
		assert.deepEqual(reading.about, {
			field: "threadId",
			title: "Re: Offer",
			from: "maria@example.com",
			date: "2026-12-02T09:00:00Z",
		});
		assert.equal(google.calls.length, 1, "each needs a yes of its own");
		await assert.rejects(
			yes(second, { ...reading, about: { ...reading.about!, title: "Newsletter" } }),
			/another call/,
		);
		t = await t.restart(context);
		await yes(second, reading);
		assert.match((await told(session, owner, 2)) ?? "", /the mail/);

		const other = await chat(owner, false, read);
		await says(owner, other);
		assert.equal((await inputOf(await asked(first, second))).about, undefined, "another chat hears no name");
	});
});

describe("what Pi knows of a mail or file", () => {
	it("comes from every answer that names one, for that chat alone", () => {
		const known = new Known();
		const learn = (tool: string, value: unknown, args = {}, session = "s1") =>
			known.learn(session, tool, args, json(value));
		const title = (args: Record<string, unknown>, session = "s1") => known.of(session, args)?.title;
		learn("search_threads", FOUND);
		assert.deepEqual([title({ threadId: "t1" }), title({ messageId: "m1" })], ["Re: Offer", "Offer"]);
		assert.equal(title({ threadId: "t1" }, "s2"), undefined);
		assert.equal(title({ messageId: "t1" }), undefined, "an ID counts for its own kind");
		learn("list_drafts", { drafts: [{ id: "d1", messageId: "m9", subject: "Later" }] });
		assert.deepEqual([title({ draftId: "d1" }), title({ replyToMessageId: "m9" })], ["Later", "Later"]);
		learn("search_files", { files: [{ id: "f1", title: "Brief", modifiedTime: "2026-12-01T00:00:00Z" }] });
		assert.deepEqual(known.of("s1", { fileId: "f1" }), {
			field: "fileId",
			title: "Brief",
			date: "2026-12-01T00:00:00Z",
		});
		learn("read_file_content", { title: "Plan" }, { fileId: "f2" });
		learn("list_shared_drives", { sharedDrives: [{ id: "s", name: "Clients" }] });
		assert.deepEqual([title({ fileId: "f2" }), title({ sharedDriveId: "s" })], ["Plan", "Clients"]);
		learn("search_threads", { threads: [{ id: "t1", messages: [{ id: "m2", sender: "maria@example.com" }] }] });
		assert.equal(title({ threadId: "t1" }), "Re: Offer", "an answer without a subject takes none away");
		known.learn("s1", "search_files", {}, { ...json({ files: [{ id: "f3", title: "x" }] }), isError: true });
		learn("search_files", { files: "none" });
		learn("get_thread", ["odd"]);
		assert.equal(title({ fileId: "f3" }), undefined);
		learn("search_files", { files: Array.from({ length: 3000 }, (_, id) => ({ id: `x${id}`, title: "x" })) });
		assert.equal(title({ fileId: "f1" }), undefined, "the oldest go");
		assert.equal(title({ fileId: "x2999" }), "x");
	});
});
