// The whole way on a real server with a session's real worker and a scripted model, against a fake Google: a person
// connects and the agent calls. What happens when Google asks: approval.test.ts.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	RequestInbox,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ConnectionsId, ConnectionsKind } from "../plugins/connections/contract.ts";
import { kindOf } from "../plugins/connections/services.ts";
import { connecting } from "./connect.ts";
import { CLIENT, FakeGoogle, question, text } from "./fake-google.ts";

const ROOT = fileURLToPath(new URL("../plugins/connections/", import.meta.url));

let google: FakeGoogle;
let t: TestServer;
let h: TestHarness;
let owner: PagePerson;
let place: WorkspaceId;
let thing: ConnectionsId;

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
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		google.uninstall();
	}
});

const { as, connect, edit, statusIs } = connecting(() => ({ google, owner, place, t, thing }));

const disconnect = async () => {
	const { account } = await statusIs("gmail", "connected");
	await as(owner, async (ctx) => (await edit(ctx)).disconnect({ account }, ctx));
};

const TOOL = "mcp__google_gmail__";
/** The agent runs `code`, then says "Done.". */
function script(code: string) {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	return h.ask("Go.", context);
}
const holds = () => h.held(thing, ({ granted }) => granted.has("use"), context);
/** Until the worker offers the tools it was told of a moment ago. */
async function ready() {
	const { ref } = await holds();
	const use = withTicks(ref as never, "use") as unknown as Awaited<ReturnType<typeof edit>>;
	await until(
		use.connections,
		(now) => now.some(({ status }) => status === "connected"),
		within("the tools", context),
	);
}
describe("connecting", () => {
	it("asks for the client once, for reading and drafts alone, and for a sign-in that lasts", async () => {
		const first = await connect("gmail");
		assert.equal(first.failure, undefined);
		assert.deepEqual(first.asked, ["secret", "manual_code"]);
		const { searchParams } = google.authorized[0]!;
		assert.deepEqual(searchParams.get("scope")?.split(" "), [
			"https://www.googleapis.com/auth/gmail.readonly",
			"https://www.googleapis.com/auth/gmail.drafts.create",
		]);
		assert.equal(searchParams.get("access_type"), "offline");
		assert.equal(searchParams.get("prompt"), "consent");
		assert.equal(searchParams.get("code_challenge_method"), "S256");
		assert.ok(!google.authorized[0]!.href.includes(CLIENT.secret));

		const second = await connect("drive");
		assert.deepEqual(second.asked, ["manual_code"], "the client is known");
		assert.equal(google.authorized[1]!.searchParams.get("scope"), "https://www.googleapis.com/auth/drive.readonly");
		const gmail = await statusIs("gmail", "connected");
		const drive = await statusIs("drive", "connected");
		assert.deepEqual([gmail.name, drive.name], ["me@example.com", "me@example.com"]);
		assert.deepEqual(
			gmail.tools.map(({ name }) => name),
			["search_threads", "get_thread", "create_draft", "send_message"],
		);
		assert.deepEqual(
			drive.tools.map(({ name }) => name),
			["search_files", "read_file_content"],
		);
	});

	it("refuses a wrong secret and permissions left unticked, without showing the secret", async () => {
		const wrong = await connect("gmail", "wrong-secret");
		assert.match(wrong.failure ?? "", /wrongClient/);
		assert.ok(!wrong.failure?.includes("wrong-secret"));
		google.grant = "https://www.googleapis.com/auth/gmail.drafts.create";
		assert.match((await connect("gmail")).failure ?? "", /unticked/);
		await statusIs("gmail", "off");
	});

	it("takes no return with another sign-in's state", async () => {
		assert.equal((await connect("gmail", CLIENT.secret, "stolen")).failure, "stray");
		assert.equal(google.tokenRequests.length, 0);
	});

	it("disconnects one service and leaves the other", async () => {
		await connect("gmail");
		await connect("drive");
		await statusIs("drive", "connected");
		await disconnect();
		await statusIs("gmail", "off");
		await statusIs("drive", "connected");
	});

	it("keeps the client after the last service is disconnected, and takes a new one", async () => {
		await connect("gmail");
		await disconnect();
		await statusIs("gmail", "off");
		assert.deepEqual((await connect("gmail")).asked, ["manual_code"]);
		const again = await connect("gmail", CLIENT.secret, undefined, "client");
		assert.deepEqual([again.failure, again.asked], [undefined, ["secret", "manual_code"]]);
		await statusIs("gmail", "connected");
	});
});

describe("a call", () => {
	beforeEach(async () => {
		assert.equal((await connect("gmail")).failure, undefined);
		await statusIs("gmail", "connected");
		await ready();
	});

	it("gives the agent's side no way to answer Google's question", async () => {
		google.answers = [question(["ALLOW_ONCE", "DENY_ONCE"], "state-1"), text("the mail")];
		script(`return await tools.${TOOL}get_thread({ threadId: "t1" });`).catch(() => {});
		const request = await as(owner, async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			for (let tries = 0; tries < 300; tries++) {
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row) return row.request;
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
			throw new Error("Google's question never came");
		});
		// As the session's worker, which holds all an agent can reach.
		const tried = await h.host.root(async (ctx) => {
			try {
				const held = await ctx.get(Request, { request });
				if (!held.answer) return "no answer to give";
				await held.answer({ answer: { choice: "ALLOW_ONCE" } }, ctx);
				return "answered";
			} catch (error) {
				return `refused: ${(error as { code?: string }).code ?? error}`;
			}
		}, context);
		assert.notEqual(tried, "answered");
		assert.equal(google.calls.length, 1);
	});

	it("gives agents the skills for a connected service, and no right with them", async () => {
		const { pack, tools } = await statusIs("gmail", "connected");
		assert.deepEqual(
			pack?.skills.map(({ id }) => id),
			["gmail:gmail-search", "gmail:gmail-write"],
		);
		await script(`return await tools.mcp__pi_connections__read_skill({ skill: "gmail:gmail-write" });`);
		assert.match(JSON.stringify(h.results()[0]), /A draft is the normal way/);
		await script(`return await tools.mcp__pi_connections__read_skill({ skill: "google-drive:drive-files" });`);
		assert.equal(h.results().at(-1)!.isError, true, "Drive isn't connected");
		for (const { name } of tools) assert.ok(kindOf("gmail", name), `${name} is one of the tools agents may use`);
		assert.equal(google.calls.length, 0);
	});

	it("never reaches Google with a tool agents may not use", async () => {
		await script(`return await tools.${TOOL}send_message({ to: "a@example.com" });`);
		assert.equal(h.results()[0]!.isError, true);
		const names = ["reply", "forward", "trash_message", "label_message", "update_draft", "delete_draft"];
		const { ref } = await holds();
		const use = withTicks(ref as never, "use") as unknown as {
			call(args: unknown, ctx: unknown): Promise<unknown>;
		};
		for (const tool of names)
			await assert.rejects(use.call({ service: "gmail", tool, arguments: {} }, context), /can't use/);
		const args = { to: ["a@example.com"], body: "x" };
		assert.deepEqual(await use.call({ service: "gmail", tool: "send_message", arguments: args }, context), {
			kind: "refused",
			why: "rule",
		});
		assert.equal(google.calls.length, 0);
	});

	it("says when Google withheld mails", async () => {
		const omittedContent = { omittedReasonCounts: [{ reason: "DATA_PROTECTION_POLICY", count: 200 }] };
		google.answers = [text("{}", { structuredContent: { threads: [], omittedContent } })];
		await script(`return await tools.${TOOL}search_threads({ query: "x" });`);
		assert.match(h.results()[0]!.text, /Gmail withheld at least 200 results \(DATA_PROTECTION_POLICY\)/);
	});

	it("renews the sign-in when the token ran out, and asks for a person when Google won't", async () => {
		google.expire();
		google.answers = [text("the mail")];
		await script(`return await tools.${TOOL}get_thread({ threadId: "t1" });`);
		assert.match(h.results()[0]!.text, /the mail/);
		assert.equal(google.tokenRequests.at(-1)?.grant_type, "refresh_token");
		google.expire();
		google.refreshFails = true;
		await script(`return await tools.${TOOL}get_thread({ threadId: "t2" });`);
		await statusIs("gmail", "again");
	});
});
