// The bridge with Pi's tools over HTTP: a call that takes long is waited for again, and nobody without the token gets in.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { asList, asText, type Json } from "../agy/acp.ts";
import { type BridgeCall, ToolBridge, WAIT_TOOL } from "../agy/bridge.ts";

let bridge: ToolBridge;
let calls: BridgeCall[];
let server: Json;
beforeEach(async () => {
	calls = [];
	bridge = new ToolBridge((call) => calls.push(call), 50);
	bridge.tools = [{ name: "bash", description: "", parameters: {} }];
	server = await bridge.start();
});
afterEach(() => bridge.close());

const post = (headers: Record<string, string>, name: string, args: Json) =>
	fetch(asText(server.url), {
		method: "POST",
		headers,
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
	});
async function call(name: string, args: Json): Promise<string> {
	const headers = Object.fromEntries(asList(server.headers).map((one) => [asText(one.name), asText(one.value)]));
	const answer = (await (await post(headers, name, args)).json()) as { result: { content: { text: string }[] } };
	return answer.result.content[0]!.text;
}

it("answers that a long call still runs, and gives its result to a later wait", async () => {
	assert.match(await call("bash", {}), /Still running/);
	const { id } = calls[0]!;
	assert.match(await call(WAIT_TOOL, { id }), /Still running/);
	bridge.settle(id, { content: [{ type: "text", text: "done" }], isError: false });
	assert.equal(await call(WAIT_TOOL, { id }), "done");
	assert.match(await call(WAIT_TOOL, { id }), /No call/);
	assert.equal(calls.length, 1);
});

it("listens no more when it was closed while it started", async () => {
	const early = new ToolBridge(() => {});
	const starting = early.start();
	early.close();
	const { url } = await starting.catch(() => ({ url: undefined }));
	if (url !== undefined) await assert.rejects(fetch(asText(url), { method: "POST" }));
});

it("refuses a caller without the token, and a tool Pi doesn't offer", async () => {
	assert.equal((await post({ authorization: "Bearer guess" }, "bash", {})).status, 401);
	assert.match(await call("rm", {}), /offers no tool/);
	assert.equal(calls.length, 0);
});
