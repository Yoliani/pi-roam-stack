// The relay between a page and another Pi: the page may reach only this Pi (its policy), and the sign-in at the other
// one stays on this server. It passes on the other Pi's own page protocol, and the addresses it answers for files and
// terminals, as they are. Whoever holds a ticket acts there as the owner, so only the owner gets one (`RemoteWire`).

import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import {
	type Context,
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
/** How long the other Pi may take to accept a socket. */
const HANDSHAKE_MS = 30_000;

type Ticket = { readonly server: string; readonly at: SignIn; until: number };
/** A connection's ticket, and the one its addresses go by. */
type WireTicket = Ticket & { readonly there: string };

/** Tickets by their secret, each ended at its time. */
class Tickets<T extends Ticket> {
	readonly #tickets = new Map<string, T>();

	give(ticket: Omit<T, "until">, lasts: number): string {
		const now = Date.now();
		for (const [old, { until }] of this.#tickets) if (until < now) this.#tickets.delete(old);
		const secret = randomBytes(32).toString("base64url");
		// Cast: the ticket given, with the one field it lacked.
		this.#tickets.set(secret, { ...ticket, until: now + lasts } as T);
		return secret;
	}

	/** Lets a ticket last from now. */
	renew(secret: string, lasts: number): void {
		const ticket = this.find(secret);
		if (ticket !== undefined) ticket.until = Date.now() + lasts;
	}

	find(secret: string | undefined): T | undefined {
		const ticket = this.#tickets.get(secret ?? "");
		return ticket === undefined || ticket.until < Date.now() ? undefined : ticket;
	}

	use(secret: string | undefined): T | undefined {
		const ticket = this.find(secret);
		this.#tickets.delete(secret ?? "");
		return ticket;
	}
}

export function serveRelay(host: FacetHost<PiRoamPrincipal>): void {
	const wires = new Tickets<WireTicket>();
	const theres = new Tickets<Ticket>();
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
					const there = theres.give({ server, at }, THERE_MS);
					return { ticket: wires.give({ server, at, there }, TICKET_MS), there };
				},
			};
		},
		{ admit: admitOwner },
	);
	contribute(host, machinesPlugin.id("relay"), (self) => {
		// Public: the addresses are used by pictures, frames and downloads, which carry no sign-in; the ticket in them is
		// what lets them through, and the other Pi checks the address's own secret too.
		const there = {
			handler: (request: HttpRequest, ctx: Context) =>
				pass(theres.find(request.params.ticket), request, ctx.abortSignal),
			public: true,
		};
		self.contribute(Http, {
			maxPayload: MESSAGE_MAX,
			sockets: {
				[`${WIRE_PATH}/:ticket`]: (socket, request) => {
					const ticket = wires.use(request.params.ticket);
					if (ticket === undefined) socket.close(4404, "gone");
					else
						relay(socket, ticket, "/chord", [LINK_PROTOCOL, `${TOKEN_PROTOCOL}${ticket.at.token}`], {
							// A page open for days keeps the addresses it was given.
							onStanding: () => theres.renew(ticket.there, THERE_MS),
						});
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

type RelayOptions = {
	readonly handshakeMs?: number;
	/** Told now and then while the two are joined. */
	readonly onStanding?: () => void;
};

/** Joins `page` to `path` on the other Pi, both ways, until either ends. */
export function relay(
	page: WebSocketHandle,
	{ server, at }: Ticket,
	path: string,
	protocols: string[],
	{ handshakeMs = HANDSHAKE_MS, onStanding }: RelayOptions = {},
): void {
	const there = new WebSocket(`${at.origin.replace(/^http/, "ws")}${path}`, protocols, {
		headers: { cookie: at.cookie },
		origin: at.origin,
		maxPayload: MESSAGE_MAX,
		// One that takes the connection and says nothing (a machine asleep behind its tunnel) would hold it for good.
		handshakeTimeout: handshakeMs,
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
		onStanding?.();
	}, PING_MS);
	there.on("pong", () => {
		answered = true;
	});
	there.on("unexpected-response", () => {
		// The sign-in kept has ended there: the page's next try makes a new one.
		forgetSignIn(server);
		there.terminate();
	});
	there.on("error", () => {
		// Perhaps no longer at the address the sign-in was made at.
		if (early !== undefined) forgetSignIn(server);
		page.close(1011, "unreachable");
	});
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
	if (encoded === undefined) return /filename="([^"]*)"/i.exec(disposition)?.[1] ?? "file";
	try {
		return decodeURIComponent(encoded);
	} catch {
		return encoded;
	}
}

/** Answers `request` as the other Pi answers it, a part of a file (`Range`) too; ends there when `signal` does. */
export async function pass(
	ticket: Ticket | undefined,
	request: HttpRequest,
	signal: AbortSignal | undefined,
): Promise<HttpResponse> {
	const path = pathThere(request);
	if (ticket === undefined || path === undefined) return { kind: "error", status: 404 };
	const { at } = ticket;
	// Not packed: the length answered is then the one of what is read.
	const headers: Record<string, string> = { cookie: at.cookie, origin: at.origin, "accept-encoding": "identity" };
	for (const name of ["range", "content-type", "content-length"]) {
		const value = request.headers.get(name);
		if (value !== null) headers[name] = value;
	}
	const sends = request.method !== "GET" && request.method !== "HEAD";
	const response = await fetch(`${at.origin}${path}`, {
		method: request.method,
		headers,
		redirect: "manual",
		...(signal === undefined ? {} : { signal }),
		...(sends ? { body: Readable.toWeb(Readable.from(request.body(FILE_MAX))) as BodyInit, duplex: "half" } : {}),
	} as RequestInit).catch((error: unknown) => {
		// An upload's own failure (too large, cut short) has a status of its own.
		if (sends) throw error;
		return undefined;
	});
	if (response === undefined) return { kind: "error", status: 502 };
	if (!response.ok) {
		await response.body?.cancel();
		// A redirect would leave the relay.
		return { kind: "error", status: response.status >= 400 ? response.status : 502 };
	}
	const total = response.headers.get("content-range")?.split("/")[1] ?? response.headers.get("content-length");
	const size = total === null || !/^\d+$/.test(total) ? undefined : Number(total);
	const reader = response.body?.getReader();
	let rest = new Uint8Array();
	// The body comes once, in order: the first read is where the asked part starts, each next one goes on from it.
	// Of a known size Pi takes each part whole, and the network's pieces are smaller; without one, what comes goes on at
	// once.
	const read = async (_offset: number, length: number) => {
		const parts: Uint8Array[] = [];
		let left = length;
		while (left > 0 && (parts.length === 0 || size !== undefined)) {
			if (rest.length === 0) {
				const next = await reader?.read();
				if (next === undefined || next.done) break;
				rest = next.value;
				continue;
			}
			const part = rest.subarray(0, left);
			rest = rest.subarray(part.length);
			left -= part.length;
			parts.push(part);
		}
		return parts.length === 1 && parts[0] !== undefined ? parts[0] : new Uint8Array(Buffer.concat(parts));
	};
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
