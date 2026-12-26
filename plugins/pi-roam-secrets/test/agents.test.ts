// The whole way with a session's worker and a scripted model: the agent looks, asks, the owner saves, and a command uses
// the key. The value is in nothing the model got, nothing stored and nothing reported.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request, RequestInbox, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type TestHarness, testHarness } from "@earendil-works/pi-roam/v1/testing";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { EVERYWHERE } from "../own.ts";
import { type TestPi, testPi } from "./pi.ts";
import { tracesOf } from "./traces.ts";

const VALUE = "demo_value_7Qm2Zx9Lk4Rt";
const TOOLS = "tools.edgardo__secrets__tools__";

let pi: TestPi;
let harness: TestHarness;
let service: Server;
/** The authorization each request to the service came with. */
let came: (string | undefined)[];
let address: string;
beforeEach(async () => {
	came = [];
	service = createServer((request, response) => {
		came.push(request.headers.authorization);
		response.end(`hello, ${request.headers.authorization}`);
	});
	await new Promise<void>((done) => service.listen(0, "127.0.0.1", done));
	address = `http://127.0.0.1:${(service.address() as AddressInfo).port}/me`;
	pi = await testPi();
	const location = { machine: pi.device, folder: pi.folder as never };
	harness = await testHarness(pi.server(), { plugins: [pi.plugin], location }, context);
});
afterEach(async () => {
	service?.close();
	await harness?.close(context);
	await pi?.close();
});

/** What the agent's script `code` answers. */
async function script(code: string): Promise<string> {
	harness.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await harness.ask("Go on.", context)).status, "done");
	return harness.results().at(-1)!.text;
}

it("asks for a missing key, is told it is there, and uses it without ever getting it", async () => {
	assert.match(await script(`return await ${TOOLS}list({})`), /"keys":\s*\[\]/);
	const why = "Reads who you are";
	const asked = await script(`return await ${TOOLS}request({ name: "DEMO_KEY", why: "${why}" })`);
	assert.match(asked, /"status":\s*"asked"/);
	const request = await pi.as(pi.owner, async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
		assert.equal(rows.length, 1);
		return rows[0]!.request;
	});
	await pi.own((own, ctx) => own.add({ name: "DEMO_KEY", value: VALUE, about: why, scope: EVERYWHERE }, ctx));
	harness.respond([fauxAssistantMessage([fauxText("Thanks.")])]);
	await pi.as(pi.owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: {} }, ctx));
	assert.match(
		await script(`return await ${TOOLS}request({ name: "DEMO_KEY", why: "${why}" })`),
		/"status":\s*"exists"/,
	);
	const command = `printf 'Authorization: Bearer %s' "$DEMO_KEY" | curl -sS -H @- ${address}`;
	const ran = await script(`return await ${TOOLS}run({ command: ${JSON.stringify(command)}, keys: ["DEMO_KEY"] })`);
	assert.deepEqual(came, [`Bearer ${VALUE}`], "the form agents are told works");
	assert.match(ran, /hello, Bearer \[hidden DEMO_KEY\]/);
	assert.match(ran, /"exitCode":\s*0/);
	assert.match(
		await script(`return await ${TOOLS}run({ command: "echo $DEMO_KEY", keys: ["OTHER_KEY"] })`),
		/no key OTHER_KEY for this session/,
	);
	const heard = JSON.stringify([harness.results(), [...harness.sections()]]);
	assert.ok(heard.includes("DEMO_KEY") && !heard.includes(VALUE));
	assert.deepEqual(await tracesOf(VALUE, pi.server().dataDir), []);
	assert.ok(!JSON.stringify([...harness.errors, ...pi.server().errors].map(String)).includes(VALUE));
});

it("runs nothing where a person switched the shell off for the agents", async () => {
	await pi.add("DEMO_KEY", VALUE);
	const run = `return await ${TOOLS}run({ command: "echo ran", keys: ["DEMO_KEY"] })`;
	assert.match(await script(run), /ran/);
	await pi.server().host.root(async (ctx) => {
		const thing = await until(
			(await ctx.get(OneThing, { kind: CodingToolsKind.name })).thing,
			(id) => id !== "",
			ctx,
		);
		await (await pi.server().client(pi.owner, context)).root(async (asOwner) => {
			const tools = await asOwner.get(CodingToolsKind.contract, { workspace: pi.root, thing: thing as never });
			await withTicks(tools, "edit")!.switchTool({ tool: "bash", on: false }, asOwner);
		}, context);
	}, context);
	const answer = await script(run);
	assert.match(answer, /switched off/);
	assert.doesNotMatch(answer, /"output"/);
});
