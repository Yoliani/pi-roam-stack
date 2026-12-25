// The relay between a page and another Pi: the page may reach only this Pi (its policy), and the sign-in at the other
// one stays on this server. It passes on the other Pi's own page protocol, and the addresses it answers for files and
// terminals, as they are. Whoever holds a ticket acts there as the owner, so only the owner gets one (`RemoteWire`).

import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import {
	contribute,
	type FacetHost,
	LINK_PROTOCOL,
	type PiRoamPrincipal,
	TOKEN_PROTOCOL,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	Http,
	type HttpRequest,
	type HttpResponse,
	WebSocket,
	type WebSocketHandle,
} from "@earendil-works/pi-roam/v1/server";
import { RadiusAccess } from "@earendil-works/pi-roam/v1/server/radius";
import { machinesPlugin } from "./plugin.ts";
import { remoteGrant } from "./remote-server.ts";
import { forgetSignIn, type SignIn, signIn } from "./remote-sign-in.ts";
import { RemoteWire, THERE_PATH, WIRE_PATH } from "./remote-wire.ts";

const TICKET_MS = 60_000;
const THERE_MS = 24 * 60 * 60_000;
/** The largest message passed on: a session's view with long tool outputs weighs megabytes. */
const MESSAGE_MAX = 64 * 1024 * 1024;
/** The largest file sent there, as Pi's own uploads take. */
const FILE_MAX = 2 * 1024 * 1024 * 1024;
/** How often the other Pi is asked whether it still stands (a machine asleep closes nothing). */
const PING_MS = 25_000;

type Ticket = { readonly server: string; readonly at: SignIn; readonly until: number };

/** Tickets by their secret, each ended at its time. */
class Tickets {
	readonly #tickets = new Map<string, Ticket>();

	give(server: string, at: SignIn, lasts: number): string {
		const now = Date.now();
		for (const [old, { until }] of this.#tickets) if (until < now) this.#tickets.delete(old);
		const secret = randomBytes(32).toString("base64url");
		this.#tickets.set(secret, { server, at, until: now + lasts });
		return secret;
	}

	find(secret: string | undefined): Ticket | undefined {
		const ticket = this.#tickets.get(secret ?? "");
		return ticket === undefined || ticket.until < Date.now() ? undefined : ticket;
	}

	use(secret: string | undefined): Ticket | undefined {
		const ticket = this.find(secret);
		this.#tickets.delete(secret ?? "");
		return ticket;
	}
}

export function serveRelay(host: FacetHost<PiRoamPrincipal>): void {
	const wires = new Tickets();
	const theres = new Tickets();
	host.serve(
		RemoteWire,
		({ server }, _principal, _admitted, self) => {
			const access = self.registry(RadiusAccess);
			return {
				open: async (_args, ctx) => {
					const grant = async () => {
						const { url, why } = await remoteGrant(access.value, server, ctx);
						if (url === undefined) throw new Error(why);
						return url;
					};
					const at = await signIn(server, grant, ctx.abortSignal);
					return { ticket: wires.give(server, at, TICKET_MS), there: theres.give(server, at, THERE_MS) };
				},
			};
		},
		{ admit: admitOwner },
	);
	contribute(host, machinesPlugin.id("relay"), (self) => {
		// Public: the addresses are used by pictures, frames and downloads, which carry no sign-in; the ticket in them is
		// what lets them through, and the other Pi checks the address's own secret too.
		const there = {
			handler: (request: HttpRequest) => pass(theres.find(request.params.ticket), request),
			public: true,
		};
		self.contribute(Http, {
			maxPayload: MESSAGE_MAX,
			sockets: {
				[`${WIRE_PATH}/:ticket`]: (socket, request) => {
					const ticket = wires.use(request.params.ticket);
					if (ticket === undefined) socket.close(4404, "gone");
					else relay(socket, ticket, "/chord", [LINK_PROTOCOL, `${TOKEN_PROTOCOL}${ticket.at.token}`]);
				},
				[`${THERE_PATH}/:ticket/*`]: {
					handler: (socket, request) => {
						const ticket = theres.find(request.params.ticket);
						const path = pathThere(request);
						if (ticket === undefined || path === undefined) socket.close(4404, "gone");
						else relay(socket, ticket, path, []);
					},
					public: true,
				},
			},
			routes: {
				[`GET ${THERE_PATH}/:ticket/*`]: { ...there, public: true },
				[`PUT ${THERE_PATH}/:ticket/*`]: { ...there, public: true },
				[`POST ${THERE_PATH}/:ticket/*`]: { ...there, public: true },
			},
		});
	});
}

/** The address `request` stands for there: a plugin's own (`/x/…`) only, never a page, a sign-in or this relay. */
function pathThere(request: HttpRequest): string | undefined {
	const prefix = `${THERE_PATH}/${encodeURIComponent(request.params.ticket ?? "")}`;
	const path = request.path.slice(prefix.length);
	if (!request.path.startsWith(prefix) || !path.startsWith("/x/") || path.startsWith("/x/edgardo.machines/"))
		return undefined;
	const query = request.query.toString();
	return query === "" ? path : `${path}?${query}`;
}

/** Joins `page` to `path` on the other Pi, both ways, until either ends. */
function relay(page: WebSocketHandle, { server, at }: Ticket, path: string, protocols: string[]): void {
	const there = new WebSocket(`${at.origin.replace(/^http/, "ws")}${path}`, protocols, {
		headers: { cookie: at.cookie },
		origin: at.origin,
		maxPayload: MESSAGE_MAX,
	});
	// What the page says while the other Pi is still being reached.
	let early: { data: Buffer; binary: boolean }[] | undefined = [];
	page.on("message", (data: Buffer, binary: boolean) => {
		if (early !== undefined) early.push({ data, binary });
		else if (there.readyState === WebSocket.OPEN) there.send(data, { binary });
	});
	there.on("open", () => {
		for (const { data, binary } of early ?? []) there.send(data, { binary });
		early = undefined;
	});
	there.on("message", (data: Buffer, binary: boolean) => {
		if (page.readyState === WebSocket.OPEN) page.send(data, { binary });
	});
	let answered = true;
	const ping = setInterval(() => {
		if (!answered) return there.terminate();
		if (there.readyState !== WebSocket.OPEN) return;
		answered = false;
		there.ping();
	}, PING_MS);
	there.on("pong", () => {
		answered = true;
	});
	there.on("unexpected-response", () => {
		// The sign-in kept has ended there: the page's next try makes a new one.
		forgetSignIn(server);
		there.terminate();
	});
	there.on("error", () => page.close(1011, "unreachable"));
	there.on("close", (code: number, why: Buffer) => {
		clearInterval(ping);
		// 1008 and the 4xxx codes: closed for what the sign-in may do, not by the network.
		if (path === "/chord" && (code === 1008 || code >= 4000)) forgetSignIn(server);
		// A terminal's codes mean something to its view; those a program can't send are the network's.
		if (code === 1000 || (code >= 3000 && code < 5000)) page.close(code, why);
		else page.close(1011, "closed");
	});
	page.on("close", () => {
		clearInterval(ping);
		there.terminate();
	});
}

/** The file name a `Content-Disposition` gives. */
function nameIn(disposition: string): string {
	const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
	return encoded === undefined
		? (/filename="([^"]*)"/i.exec(disposition)?.[1] ?? "file")
		: decodeURIComponent(encoded);
}

/** Answers `request` as the other Pi answers it, a part of a file (`Range`) too. */
async function pass(ticket: Ticket | undefined, request: HttpRequest): Promise<HttpResponse> {
	const path = pathThere(request);
	if (ticket === undefined || path === undefined) return { kind: "error", status: 404 };
	const { at } = ticket;
	const headers: Record<string, string> = { cookie: at.cookie, origin: at.origin };
	for (const name of ["range", "content-type", "content-length"]) {
		const value = request.headers.get(name);
		if (value !== null) headers[name] = value;
	}
	const sends = request.method !== "GET";
	const response = await fetch(`${at.origin}${path}`, {
		method: request.method,
		headers,
		redirect: "manual",
		...(sends ? { body: Readable.toWeb(Readable.from(request.body(FILE_MAX))) as BodyInit, duplex: "half" } : {}),
	} as RequestInit);
	if (!response.ok) {
		await response.body?.cancel();
		// A redirect would leave the relay.
		return { kind: "error", status: response.status >= 400 ? response.status : 502 };
	}
	const reader = response.body?.getReader();
	let rest = new Uint8Array();
	// The body comes once, in order: the first read is where the asked part starts, each next one goes on from it.
	const read = async (_offset: number, length: number) => {
		while (rest.length === 0) {
			const next = await reader?.read();
			if (next === undefined || next.done) return new Uint8Array();
			rest = next.value;
		}
		const part = rest.subarray(0, length);
		rest = rest.subarray(length);
		return part;
	};
	const total = response.headers.get("content-range")?.split("/")[1] ?? response.headers.get("content-length");
	const size = total === null || !/^\d+$/.test(total) ? undefined : Number(total);
	// Shown, never run: `inline` adds a sandbox to its policy, so nothing of that machine's is a script of this Pi's page.
	const policy = response.headers.get("content-security-policy");
	const saved = response.headers.get("content-disposition");
	return {
		kind: "bytes",
		mime: response.headers.get("content-type") ?? "application/octet-stream",
		...(saved === null || !saved.startsWith("attachment") ? { inline: true } : { download: nameIn(saved) }),
		read,
		...(size === undefined ? {} : { size, ranges: response.headers.get("accept-ranges") === "bytes" }),
		headers: {
			...(policy === null ? {} : { "content-security-policy": policy }),
		},
	};
}
