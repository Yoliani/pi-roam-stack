// The relay's two halves against a stand-in for the other Pi on this machine: what it answers for a file, and a socket.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { createServer, type IncomingMessage, type RequestListener, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, it, mock } from "node:test";
import { type HttpRequest, WebSocket, type WebSocketHandle } from "@earendil-works/pi-roam/v1/server";
import { pass, relay } from "../remote-relay.ts";
import { signIn } from "../remote-sign-in.ts";
import { THERE_PATH } from "../remote-wire.ts";

let other: Server | undefined;
/** Everything open at the other Pi's end: a server doesn't count a socket that asked for an upgrade as its own. */
const sockets = new Set<Socket>();
const pages: Page[] = [];
// Also after a failed assertion: anything left open would keep the test's process alive.
afterEach(() => {
	mock.timers.reset();
	for (const page of pages.splice(0)) page.emit("close");
	for (const socket of sockets) socket.destroy();
	sockets.clear();
	other?.close();
});

/** The other Pi, answering by `listener`; answers the ticket to it. */
async function pi(listener: RequestListener) {
	other = createServer(listener).listen(0, "127.0.0.1");
	other.on("connection", (socket) => sockets.add(socket));
	await once(other, "listening");
	const origin = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
	return { server: "other", at: { origin, cookie: "", token: "" }, until: Number.POSITIVE_INFINITY };
}

const asking = (method = "GET", headers: Record<string, string> = {}) =>
	({
		method,
		path: `${THERE_PATH}/t/x/files/a`,
		params: { ticket: "t" },
		query: new URLSearchParams(),
		headers: new Headers(headers),
		body: async function* () {},
	}) as unknown as HttpRequest;
/** What Pi's server reads of a body at once: with a known size it takes no less. */
const PIECE = 256 * 1024;

it("passes a large file on in the whole pieces Pi's server asks for", async () => {
	const file = Buffer.alloc(3 * PIECE + 17, 7);
	const ticket = await pi((request, response) => {
		assert.equal(request.headers["accept-encoding"], "identity", "a packed file's length is not its own");
		response.setHeader("content-length", file.length).end(file);
	});
	const answer = await pass(ticket, asking(), undefined);
	assert.ok(answer.kind === "bytes");
	assert.equal(answer.size, file.length);
	for (let at = 0; at < file.length; at += PIECE) {
		const want = Math.min(PIECE, file.length - at);
		assert.equal((await answer.read(at, want, undefined as never)).byteLength, want);
	}
});

it("passes on what comes when it comes, where the length isn't known", async () => {
	const ticket = await pi((_request, response) => {
		response.write("first");
	});
	const answer = await pass(ticket, asking(), undefined);
	assert.ok(answer.kind === "bytes");
	assert.equal(Buffer.from(await answer.read(0, PIECE, undefined as never)).toString(), "first");
});

it("ends the other Pi's answer when the page leaves", async () => {
	let left = false;
	const ticket = await pi((_request, response) => {
		response.on("close", () => {
			left = true;
		});
		response.setHeader("content-length", 1e9).write(Buffer.alloc(1000));
	});
	const page = new AbortController();
	const answer = await pass(ticket, asking(), page.signal);
	assert.equal(answer.kind, "bytes");
	page.abort();
	for (let tries = 0; !left && tries < 40; tries++) await new Promise((done) => setTimeout(done, 25));
	assert.ok(left);
});

it("answers HEAD, an unreachable Pi and a file name that is no UTF-8 without failing", async () => {
	const ticket = await pi((_request, response) => {
		response.setHeader("content-disposition", "attachment; filename*=UTF-8''%E0%A4%A").end();
	});
	assert.equal((await pass(ticket, asking("HEAD"), undefined)).kind, "bytes");
	const named = await pass(ticket, asking(), undefined);
	assert.equal(named.kind === "bytes" ? named.download : "", "%E0%A4%A");
	const gone = { ...ticket, at: { ...ticket.at, origin: "http://127.0.0.1:1" } };
	assert.deepEqual(await pass(gone, asking(), undefined), { kind: "error", status: 502 });
});

/** The page's end of a relayed socket. */
class Page extends EventEmitter {
	readyState: number = WebSocket.OPEN;
	readonly closed = once(this, "closed") as Promise<[number]>;
	constructor() {
		super();
		pages.push(this);
	}
	close(code: number) {
		this.emit("closed", code);
	}
	send() {
		this.emit("said");
	}
}

it("gives up on a Pi that never answers the socket, and signs in anew the next time", async () => {
	const { at } = await pi((_request, response) => {
		response.setHeader("set-cookie", "a=b").end(JSON.stringify({ token: "t" }));
	});
	// It takes the connection and says nothing.
	other?.on("upgrade", () => undefined);
	let grants = 0;
	const grant = async () => {
		grants++;
		return `${at.origin}/open`;
	};
	const kept = await signIn("quiet", grant, undefined);
	await signIn("quiet", grant, undefined);
	assert.equal(grants, 1, "the sign-in made is used again");
	const page = new Page();
	const ticket = { server: "quiet", at: kept, until: Number.POSITIVE_INFINITY };
	relay(page as unknown as WebSocketHandle, ticket, "/chord", [], { handshakeMs: 200 });
	const [code] = await Promise.race([
		page.closed,
		new Promise<[string]>((done) => setTimeout(() => done(["still waits"]), 2000)),
	]);
	assert.equal(code, 1011);
	await signIn("quiet", grant, undefined);
	assert.equal(grants, 2);
});

/** The other Pi's end of the next socket, accepted (RFC 6455). */
async function accepted(): Promise<Socket> {
	const [request, socket] = (await once(other as Server, "upgrade")) as [IncomingMessage, Socket];
	const key = `${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`;
	const accept = createHash("sha1").update(key).digest("base64");
	socket.write(
		`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
	);
	return socket;
}

it("says while the two are joined that they are, and no longer after", async () => {
	mock.timers.enable({ apis: ["setInterval"] });
	const ticket = await pi(() => undefined);
	const joined = accepted();
	const page = new Page();
	let stood = 0;
	relay(page as unknown as WebSocketHandle, ticket, "/chord", [], { onStanding: () => stood++ });
	mock.timers.tick(25_000);
	assert.equal(stood, 0, "not while it is being reached");
	const there = await joined;
	const said = once(page, "said");
	// A whole text message, "hi".
	there.write(Buffer.from([0x81, 2, 0x68, 0x69]));
	await said;
	mock.timers.tick(25_000);
	assert.equal(stood, 1);
	const [frame] = (await once(there, "data")) as [Buffer];
	assert.equal(frame[0], 0x89, "a ping");
	page.emit("close");
	mock.timers.tick(25_000);
	assert.equal(stood, 1);
});
