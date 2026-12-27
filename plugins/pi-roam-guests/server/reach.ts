// The two ways out: the call to the guest's webhook, and the test of the door's own public address. Both go over https to
// public addresses only, checked at the connection itself, so that a name which points somewhere else a moment later
// gains nothing. No redirect is followed: a key goes nowhere else. Nothing of an answer but its status is kept.

import dns from "node:dns";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Why } from "../contract.ts";

const TIMEOUT_MS = 20_000;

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
/** Tailscale's own: with it on this Mac, a Funnel's public name leads here. */
const tailnet = new BlockList();
tailnet.addSubnet("100.64.0.0", 10, "ipv4");
tailnet.addSubnet("fd7a:115c:a1e0::", 48, "ipv6");

export function isPublic(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return !closed.check(address, "ipv4");
	return family === 6 && open.check(address, "ipv6") && !closed.check(address, "ipv6");
}
const isOwnTailnet = (address: string) => tailnet.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");

class NotPublic extends Error {}

/** A public https address as typed; `undefined` for anything else. */
export function publicUrl(text: string): URL | undefined {
	const url = URL.parse(text.trim());
	if (url?.protocol !== "https:" || url.username !== "" || url.password !== "") return undefined;
	const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
	if (isIP(host) ? !isPublic(host) : !host.includes(".") || /\.(local|localhost|internal|lan|home\.arpa)$/.test(host))
		return undefined;
	url.hash = "";
	return url;
}

/** Resolves a name; refused when any address it stands for is not `allowed`. */
export const lookupOnly =
	(allowed: (address: string) => boolean): LookupFunction =>
	(hostname, options, done) => {
		dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
			const [first] = addresses ?? [];
			if (error) return done(error, "", 4);
			if (first === undefined || !addresses.every(({ address }) => allowed(address)))
				return done(new NotPublic("guests: not a public address"), "", 4);
			// Cast: Node takes the whole list where it asked for all.
			if (options.all) return (done as unknown as (error: null, all: typeof addresses) => void)(null, addresses);
			done(null, first.address, first.family);
		});
	};

type Sent = { readonly status: number } | { readonly why: "private" | "network" };

function send(
	url: URL,
	headers: Record<string, string>,
	body: string,
	allowed: (address: string) => boolean,
): Promise<Sent> {
	return new Promise((resolve) => {
		const request = https.request(
			url,
			{
				method: "POST",
				headers: { ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(body) },
				lookup: lookupOnly(allowed),
				agent: false,
				signal: AbortSignal.timeout(TIMEOUT_MS),
			},
			(response) => {
				resolve({ status: response.statusCode ?? 0 });
				response.destroy();
			},
		);
		// The error's own words can hold the address: only what kind it is goes on.
		request.on("error", (error) => resolve({ why: error instanceof NotPublic ? "private" : "network" }));
		request.end(body);
	});
}

/** The routine's address and its key. */
export type Hook = { readonly url: string; readonly key: string };

/** Calls a guest: `none` once its routine took the call, which starts a run. xAI documents 200 for that alone. */
export async function ring({ url, key }: Hook, id: string, context: string): Promise<Why> {
	const target = publicUrl(url);
	if (target === undefined) return "private";
	const headers = { authorization: `Bearer ${key}`, "idempotency-key": id };
	const sent = await send(target, headers, JSON.stringify({ context, source: "Pi Roam" }), isPublic);
	if ("why" in sent) return sent.why;
	return sent.status === 200 ? "none" : (STATUS[sent.status] ?? "status");
}

const STATUS: Readonly<Record<number, Why>> = {
	400: "key",
	401: "key",
	403: "key",
	404: "gone",
	429: "busy",
	503: "busy",
};

/** Knocks at the door from outside with `mark`. Whether it arrived only the door knows: it answers strangers nothing. */
export async function knock(address: string, mark: string): Promise<Why> {
	const url = publicUrl(`${address}/mcp`);
	if (url === undefined) return "private";
	const allowed = (each: string) => isPublic(each) || isOwnTailnet(each);
	const sent = await send(url, { authorization: `Bearer ${mark}` }, "{}", allowed);
	return "why" in sent ? sent.why : "none";
}
