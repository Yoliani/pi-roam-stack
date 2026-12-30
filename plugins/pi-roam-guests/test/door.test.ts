// The door itself: what a stranger learns (nothing), what a key's holder may send, and that a real MCP client of either
// protocol gets along with it.
import assert from "node:assert/strict";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { afterEach, beforeEach, it } from "node:test";
import { McpClient, StreamableHttpTransport } from "@earendil-works/pi-roam/v1/server";
import { MAY_NOTHING } from "../contract.ts";
import { BODY_MAX, openDoor, RATE } from "../server/door.ts";
import { toolsFor } from "../server/tools.ts";
import { freePort } from "./pi.ts";

const KEY = "pi_guest_right";
let port: number;
let close: () => Promise<void>;
let used: unknown[];
beforeEach(async () => {
	port = await freePort();
	used = [];
	const run = async (tool: { readonly name: string }, args: object) => {
		used.push([tool.name, args]);
		return { text: "done" };
	};
	close = await openDoor(port, {
		enter: (key) =>
			key === KEY ? { guest: "grace", visit: { tools: toolsFor(MAY_NOTHING, false), run } } : undefined,
		failed: (error) => assert.fail(String(error)),
	});
});
afterEach(() => close());

type Knock = RequestInit & { readonly path?: string; readonly key?: string };
const knock = async (init: Knock = {}) => {
	const { path = "/mcp", key = KEY, headers, ...rest } = init;
	const response = await fetch(`http://127.0.0.1:${port}${path}`, {
		method: "POST",
		headers: { ...(key === "" ? {} : { authorization: `Bearer ${key}` }), ...(headers as object) },
		...rest,
	});
	const all = Object.fromEntries([...response.headers].filter(([name]) => name !== "date"));
	return { status: response.status, headers: all, text: await response.text() };
};
const rpc = (method: string, params: object = {}, id: unknown = 1) =>
	JSON.stringify({ jsonrpc: "2.0", id, method, params });

it("tells a stranger the same nothing, whatever they ask", async () => {
	const first = await knock({ key: "", body: rpc("tools/list") });
	assert.deepEqual(first, { status: 401, headers: { connection: "close", "content-length": "0" }, text: "" });
	for (const init of [
		{ key: "wrong" },
		{ key: `${KEY}x`, body: rpc("tools/list") },
		{ key: "", path: "/" },
		{ key: "wrong", path: "/.well-known/oauth-protected-resource", method: "GET" },
		{ key: "", method: "DELETE" },
		{ key: "wrong", body: "x".repeat(1_000) },
		{ key: "", headers: { authorization: `Basic ${KEY}` } },
		{ key: "wrong", headers: { origin: "https://evil.example.com" } },
	] as Knock[])
		assert.deepEqual(await knock(init), first, JSON.stringify(init).slice(0, 80));
	assert.deepEqual(used, []);
});

it("listens on this machine only", async () => {
	const outside = Object.values(networkInterfaces())
		.flat()
		.find((each) => each?.family === "IPv4" && !each.internal)?.address;
	if (outside === undefined) return;
	const how = await new Promise((done) => {
		const socket = connect(port, outside, () => done("open"));
		socket.on("error", () => done("refused"));
		socket.setTimeout(3_000, () => done("silent"));
		socket.unref();
	});
	assert.notEqual(how, "open");
});

it("takes one path, one method, JSON of a limited size, and nothing from a browser", async () => {
	assert.equal((await knock({ body: rpc("ping") })).status, 200);
	assert.equal((await knock({ path: "/some/prefix/mcp", body: rpc("ping") })).status, 200, "a proxy may keep one");
	assert.equal((await knock({ path: "/mcp2", body: rpc("ping") })).status, 404);
	assert.equal((await knock({ method: "GET" })).status, 405);
	assert.equal((await knock({ body: rpc("ping"), headers: { origin: "https://grok.com" } })).status, 403);
	assert.equal((await knock({ body: "{" })).status, 400);
	const long = "x".repeat(BODY_MAX + 1);
	assert.equal((await knock({ body: long }).catch(() => ({ status: 413 }))).status, 413);
	const stream = new Blob([long]).stream();
	const chunked = await knock({ body: stream, duplex: "half" } as RequestInit).catch(() => ({ status: 413 }));
	assert.equal(chunked.status, 413, "also without its length");
	assert.deepEqual(used, []);
});

it("refuses arguments a tool doesn't take", async () => {
	const call = async (name: string, args: unknown) =>
		JSON.parse((await knock({ body: rpc("tools/call", { name, arguments: args }) })).text);
	for (const args of [
		{},
		{ call: "a" },
		{ call: "a", text: 1 },
		{ call: "a", text: " " },
		{ call: "a", text: "b", x: "" },
		[],
	])
		assert.equal((await call("pi_answer", args)).error.code, -32602, JSON.stringify(args));
	assert.equal((await call("pi_answer", { call: "a", text: "b".repeat(20_001) })).error.code, -32602);
	assert.equal((await call("toString", {})).error.code, -32602);
	assert.deepEqual(used, []);
	assert.equal((await call("pi_answer", { call: "a", text: "b" })).result.isError, false);
	assert.deepEqual(used, [["pi_answer", { call: "a", text: "b" }]]);
	assert.equal(
		(await knock({ body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) })).status,
		202,
	);
});

it("slows down whoever asks too much", async () => {
	const all = await Promise.all(Array.from({ length: RATE + 5 }, () => knock({ body: rpc("ping") })));
	// A new minute may begin meanwhile.
	assert.ok(all.filter(({ status }) => status === 429).length <= 5);
	const again = await Promise.all(Array.from({ length: 2 * RATE }, () => knock({ body: rpc("ping") })));
	assert.ok(again.some(({ status }) => status === 429));
	assert.equal((await knock({ key: "wrong" })).status, 401);
});

for (const protocol of ["auto", "2026-07-28"] as const)
	it(`gets along with an MCP client (${protocol})`, async () => {
		const client = new McpClient({ name: "test", version: "1", protocol });
		const transport = new StreamableHttpTransport({
			url: `http://127.0.0.1:${port}/mcp`,
			headers: { authorization: `Bearer ${KEY}` },
		});
		await client.connect(transport);
		const tools = await client.listTools();
		assert.deepEqual(
			tools.map(({ name }) => name),
			["pi_answer"],
		);
		const result = await client.callTool("pi_answer", { call: "a", text: "b" });
		assert.deepEqual(result.content, [{ type: "text", text: "done" }]);
		await client.close();
	});
