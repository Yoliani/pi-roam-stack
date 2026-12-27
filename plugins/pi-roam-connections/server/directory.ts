// integrations.sh, a public directory of services, asked only while a person searches or adds one. What it answers is
// text by others: read field by field, cut short, and nothing in it is taken as true about a server.
import { BEARER, type Found, isKeyHeader, type KeyHeader } from "../added.ts";
import { isRecord } from "../json.ts";
import { SERVICE_IDS, SERVICES } from "../services.ts";
import { NotReached, publicFetch, publicUrl } from "./net.ts";

export const DIRECTORY = "https://integrations.sh";
const MOST = 20;
const ANSWER_MS = 15_000;

/** A line of others' text: no control or direction characters, cut to `most`. */
export const plain = (value: unknown, most: number): string =>
	typeof value === "string"
		? value
				.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
				.trim()
				.slice(0, most)
		: "";

async function ask(path: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
	const limit = AbortSignal.timeout(ANSWER_MS);
	const response = await publicFetch(`${DIRECTORY}${path}`, {
		headers: { accept: "application/json" },
		signal: signal ? AbortSignal.any([signal, limit]) : limit,
	});
	if (!response.ok) throw new NotReached("notReached");
	const body: unknown = await response.json();
	if (!isRecord(body)) throw new NotReached("notReached");
	return body;
}

/** `Authorization: Bearer {token}` as the directory writes it. */
function headerIn(auth: unknown): KeyHeader | undefined {
	const [, name = "", before = ""] =
		(isRecord(auth) ? plain(auth.header, 160) : "").match(/^([\w-]+):\s*(.*)\{[^{}]*\}$/) ?? [];
	const header = { name, before: before.slice(0, 40) };
	return isKeyHeader(header) ? header : undefined;
}

const BUILT_IN: ReadonlySet<string> = new Set(SERVICE_IDS.map((service) => new URL(SERVICES[service].url).host));
export const isBuiltIn = (url: string): boolean => BUILT_IN.has(URL.parse(url)?.host ?? "");

function usable(url: string): string {
	try {
		return publicUrl(url).href;
	} catch {
		return "";
	}
}
const owns = (domain: string, url: string): boolean => {
	const host = URL.parse(url)?.hostname ?? "";
	return host === domain || host.endsWith(`.${domain}`);
};

/** Throws when the directory can't be reached or answers in a way Pi doesn't know. */
export async function search(words: string, signal?: AbortSignal): Promise<Found[]> {
	const { results } = await ask(`/api/search?${new URLSearchParams({ q: words, limit: String(MOST) })}`, signal);
	if (!Array.isArray(results)) throw new NotReached("notReached");
	const found: Found[] = [];
	for (const one of results.slice(0, MOST)) {
		if (!isRecord(one)) continue;
		const domain = plain(one.domain, 200);
		if (!/^[a-z0-9.-]+$/i.test(domain)) continue;
		const surfaces = (Array.isArray(one.surfaces) ? one.surfaces : []).filter(isRecord);
		const servers = surfaces.filter(({ kind, url }) => kind === "mcp" && typeof url === "string");
		if (servers.some(({ url }) => isBuiltIn(String(url)))) continue;
		const about = { name: plain(one.name, 80) || domain, about: plain(one.description, 200), domain };
		const known = servers
			.map(({ auth, url }) => ({ url: usable(String(url)), header: headerIn(auth) }))
			.filter(({ url }) => url);
		if (known.length === 0) found.push({ ...about, url: "", header: BEARER, keyed: false });
		for (const { header, url } of known)
			found.push({ ...about, url, header: header ?? BEARER, keyed: header !== undefined });
	}
	// One server listed under several names shows once, under the name it belongs to.
	const shown = found.filter(
		(one) =>
			!one.url ||
			(found.find((other) => other.url === one.url && owns(other.domain, one.url)) ??
				found.find((other) => other.url === one.url)) === one,
	);
	return [...shown.filter(({ url }) => url), ...shown.filter(({ url }) => !url)];
}

/** The name the directory gives a server, `""` when it doesn't say. */
export async function nameOf(domain: string, url: string, signal?: AbortSignal): Promise<string> {
	try {
		const { surfaces } = await ask(`/api/${encodeURIComponent(domain)}/surface`, signal);
		const one = (Array.isArray(surfaces) ? surfaces : []).find(
			(surface) => isRecord(surface) && surface.type === "mcp" && usable(String(surface.url)) === url,
		);
		return isRecord(one) ? plain(one.name, 80).replace(/\s*\b(remote\s+)?MCP(\s+server)?$/i, "") : "";
	} catch {
		return "";
	}
}
