// The providers' services on this machine: every TLS connection the plugin opens is handed to one local server, which
// notes the host it was meant for. So the real addresses are used, and nothing leaves the machine.

import { createServer, type IncomingMessage } from "node:http";
import net, { type AddressInfo } from "node:net";
import { mock } from "node:test";
import tls from "node:tls";
import { type WebSocket, WebSocketServer } from "ws";

export type Socket = {
	readonly request: IncomingMessage;
	readonly socket: WebSocket;
	/** The next message the plugin sends; binary ones as `Buffer`. */
	next(): Promise<Record<string, unknown>>;
	/** Skips to the next message of `type` (its `type`, or a key it has, as Gemini names them). */
	until(type: string): Promise<Record<string, unknown>>;
	send(event: object): void;
};
export type Posted = { host: string; path: string; headers: IncomingMessage["headers"]; body: string };

export async function fakeProvider() {
	const hosts: string[] = [];
	const posted: Posted[] = [];
	let answer: { status: number; body?: string; headers?: Record<string, string> } = { status: 201, body: "v=0\r\n" };
	let refuse: number | undefined;
	let held: Promise<void> | undefined;
	const sockets: Socket[] = [];
	const waiting: ((socket: Socket) => void)[] = [];
	const server = createServer(async (request, response) => {
		let body = "";
		for await (const chunk of request) body += chunk;
		posted.push({ host: request.headers.host ?? "", path: request.url ?? "", headers: request.headers, body });
		await held;
		response.writeHead(answer.status, answer.headers).end(answer.body);
	});
	const wss = new WebSocketServer({ noServer: true });
	server.on("upgrade", (request, raw, head) => {
		if (refuse !== undefined) {
			raw.end(`HTTP/1.1 ${refuse} Refused\r\nContent-Length: 0\r\n\r\n`);
			return;
		}
		wss.handleUpgrade(request, raw, head, (ws) => {
			const queue: Record<string, unknown>[] = [];
			const readers: ((message: Record<string, unknown>) => void)[] = [];
			ws.on("message", (data, binary) => {
				const message = binary ? { type: "binary", data } : JSON.parse(data.toString());
				const reader = readers.shift();
				if (reader) reader(message);
				else queue.push(message);
			});
			const next = () => {
				const message = queue.shift();
				return message
					? Promise.resolve(message)
					: new Promise<Record<string, unknown>>((done) => {
							readers.push(done);
						});
			};
			const socket: Socket = {
				request,
				socket: ws,
				next,
				async until(type) {
					for (;;) {
						const message = await next();
						if (message.type === type || type in message) return message;
					}
				},
				send: (event) => ws.send(JSON.stringify(event)),
			};
			const taker = waiting.shift();
			if (taker) taker(socket);
			else sockets.push(socket);
		});
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as AddressInfo;
	const connect = mock.method(tls, "connect", (options: tls.ConnectionOptions) => {
		hosts.push(options.servername || String(options.host));
		const socket = net.connect(port, "127.0.0.1");
		socket.once("connect", () => socket.emit("secureConnect"));
		return socket as unknown as tls.TLSSocket;
	});
	return {
		/** For another process, whose connections `fake-tls.mjs` brings here. */
		port,
		/** Answers no request until the function it gives is called. */
		holds() {
			const hold = Promise.withResolvers<void>();
			held = hold.promise;
			return hold.resolve;
		},
		/** The hosts connected to, in order. */
		hosts,
		posted,
		answers(next: typeof answer) {
			answer = next;
		},
		/** Refuses sockets with this HTTP status. */
		refuses(status: number) {
			refuse = status;
		},
		/** The next socket the plugin opens. */
		opened(): Promise<Socket> {
			const socket = sockets.shift();
			return socket
				? Promise.resolve(socket)
				: new Promise((done) => {
						waiting.push(done);
					});
		},
		async close() {
			connect.mock.restore();
			for (const client of wss.clients) client.terminate();
			server.closeAllConnections();
			await new Promise((done) => server.close(done));
		},
	};
}
export type FakeProvider = Awaited<ReturnType<typeof fakeProvider>>;
