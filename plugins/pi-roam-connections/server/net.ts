// The way out to addresses others wrote: only to public ones over https, checked at the connection itself, so a name
// that points somewhere else a moment later gains nothing.
import dns from "node:dns";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import type { Unfit } from "../added.ts";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const CONNECT_MS = 20_000;

export class NotReached extends Error {
	readonly unfit: Unfit;
	constructor(unfit: Unfit) {
		super(`connections: ${unfit}`);
		this.unfit = unfit;
	}
}

const closed = new BlockList();
for (const [net, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 3],
] as const)
	closed.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16],
	["3fff::", 20],
] as const)
	closed.addSubnet(net, prefix, "ipv6");
const open = new BlockList();
open.addSubnet("2000::", 3, "ipv6");

export function isPublic(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return !closed.check(address, "ipv4");
	return family === 6 && open.check(address, "ipv6") && !closed.check(address, "ipv6");
}

/** Networks of one's own: at home, in an office, over a VPN. Never this computer itself, nor what hosts keep for themselves. */
const own = new BlockList();
for (const [net, prefix] of [
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["172.16.0.0", 12],
	["192.168.0.0", 16],
] as const)
	own.addSubnet(net, prefix, "ipv4");
own.addSubnet("fc00::", 7, "ipv6");
/** Addresses in there that clouds keep for the machine's own secrets. */
const OWN_BUT = new Set(["100.100.100.200", "fd00:ec2::254", "fd20:ce::254"]);
export const isNear = (address: string): boolean => {
	const family = isIP(address);
	return family !== 0 && !OWN_BUT.has(address) && own.check(address, family === 4 ? "ipv4" : "ipv6");
};
/** `near`: the person confirmed that this very host is in their own network. */
export interface Near {
	readonly near?: boolean;
}
export const mayReach = (address: string, { near = false }: Near = {}): boolean =>
	isPublic(address) || (near && isNear(address));

/** Refuses the name when any address it stands for may not be reached. */
const lookupFor =
	(to: Near): LookupFunction =>
	(hostname, options, done) => {
		dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
			if (error) return done(error, "", 4);
			const [first] = addresses;
			if (!first || !addresses.every(({ address }) => mayReach(address, to)))
				return done(new NotReached("notPublic"), "", 4);
			if (options.all) return (done as unknown as (error: null, all: typeof addresses) => void)(null, addresses);
			done(null, first.address, first.family);
		});
	};

/** The address as Pi keeps it. */
export function publicUrl(text: string, to: Near = {}): URL {
	const url = URL.parse(text.trim());
	if (!url || url.username || url.password || /[{}]|%7[bd]/i.test(url.href)) throw new NotReached("wrongAddress");
	if (url.protocol !== "https:") throw new NotReached("notHttps");
	const host = url.hostname.replace(/^\[|\]$/g, "");
	if (isIP(host) ? !mayReach(host, to) : !host.includes(".")) throw new NotReached("notPublic");
	url.hash = "";
	return url;
}

function once(url: URL, init: RequestInit, headers: Headers, to: Near): Promise<Response> {
	const { body, method = "GET", signal } = init;
	if (body !== undefined && body !== null && typeof body !== "string" && !(body instanceof URLSearchParams))
		return Promise.reject(new Error("connections: only text goes out"));
	const { promise, reject, resolve } = Promise.withResolvers<Response>();
	const sent = body === undefined || body === null ? undefined : Buffer.from(String(body));
	if (sent) headers.set("content-length", String(sent.byteLength));
	if (body instanceof URLSearchParams && !headers.has("content-type"))
		headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
	// What comes back is read as it is.
	headers.set("accept-encoding", "identity");
	const request = https.request(
		url,
		{
			method,
			headers: Object.fromEntries(headers),
			lookup: lookupFor(to),
			agent: false,
			...(signal ? { signal } : {}),
		},
		(message) => {
			clearTimeout(late);
			const back = new Headers();
			for (let at = 0; at < message.rawHeaders.length; at += 2)
				back.append(message.rawHeaders[at] ?? "", message.rawHeaders[at + 1] ?? "");
			let size = 0;
			message.on("data", (chunk: Buffer) => {
				size += chunk.byteLength;
				if (size > MAX_BYTES) message.destroy(new Error("connections: the answer is too long"));
			});
			const status = message.statusCode ?? 502;
			const empty = status === 204 || status === 205 || status === 304;
			message.pause();
			if (empty) message.resume();
			resolve(
				new Response(empty ? null : (Readable.toWeb(message) as ReadableStream<Uint8Array>), {
					status: status < 200 || status > 599 ? 502 : status,
					headers: back,
				}),
			);
		},
	);
	// How long an answer may take is the caller's matter: a tool can work for a while.
	const late = setTimeout(() => request.destroy(new NotReached("notReached")), CONNECT_MS);
	request.on("socket", (socket) => socket.once("secureConnect", () => clearTimeout(late)));
	request.on("error", (error) => {
		clearTimeout(late);
		reject(error);
	});
	request.end(sent);
	return promise;
}

/**
 * `fetch` for such an address. A redirect is followed on the same origin only: a key or token goes nowhere else. With
 * `stays` none is followed at all.
 */
export async function publicFetch(
	input: string | URL,
	init: RequestInit = {},
	to: Near & { readonly stays?: boolean } = {},
): Promise<Response> {
	let url = publicUrl(String(input), to);
	for (let hop = 0; ; hop++) {
		const response = await once(url, init, new Headers(init.headers), to);
		const where = response.headers.get("location");
		if (response.status < 300 || response.status > 399 || response.status === 304 || !where) return response;
		await response.body?.cancel();
		const next = URL.parse(where, url);
		const kept = (init.method ?? "GET") === "GET" || response.status === 307 || response.status === 308;
		if (to.stays || hop >= MAX_REDIRECTS || next?.origin !== url.origin || !kept) throw new NotReached("notReached");
		url = publicUrl(next.href, to);
	}
}
