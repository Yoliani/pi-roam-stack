// Connector packs: reads their files, refuses what breaks the format, and makes from them the card a person says yes to,
// the view of a result and the mark a rule is kept with. A pack holds data. It can narrow what agents may do, never widen
// it; it can't leave a field out; and a link it shows goes only to hosts it names.
import { createHash } from "node:crypto";
import {
	arr,
	bool,
	type ComposeContext,
	checkValue,
	int,
	type JsonValue,
	map,
	obj,
	oneOf,
	opt,
	type RegistryTable,
	type Schema,
	type Static,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { type Added, hostOf, type PackService } from "../added.ts";
import type { ServiceTool } from "../contract.ts";
import { counted, hasLink } from "../count.ts";
import { isRecord } from "../json.ts";
import { As, at, type Card, CardField, type PackInfo, spoken, type View, type ViewItem, Words } from "../pack.ts";
import { same } from "../requests.ts";
import { plain } from "./directory.ts";
import { publicUrl } from "./net.ts";
import { Actions, type Rest, wrongIn } from "./rest.ts";

/** A pack's files by their path in it, such as `plugin.json` or `skills/pages/SKILL.md`. */
export type PackFiles = { readonly [path: string]: string };

export const EXTENSION = "tech.wizards.connections";
const PLUGIN_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json";
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

const Manifest = obj({
	$schema: str(),
	name: str({ min: 1, max: 64 }),
	version: str({ min: 1, max: 40 }),
	description: str({ min: 1, max: 600 }),
	author: opt(obj({ name: opt(str()), email: opt(str()), url: opt(str()) })),
	homepage: opt(str()),
	repository: opt(str()),
	license: opt(str()),
	keywords: opt(arr(str())),
	/** Other clients' parts stay unread. */
	extensions: map(map(unknown())),
});
const Ours = obj({
	/** What people call the service. */
	title: opt(str({ min: 1, max: 80 })),
	/** What it is for, in a few words. */
	line: opt(Words),
	/** The hosts a result's links may go to. */
	links: opt(arr(str({ max: 200 }), { max: 20 })),
	/** Work to ask for, as a person would say it. */
	prompts: opt(arr(Words, { max: 5 })),
	/** What a person should know before they connect it, such as what it costs. */
	notes: opt(arr(Words, { max: 4 })),
	/** What Pi asks for where it registers itself. Without them, what the server names. */
	scopes: opt(arr(str({ min: 1, max: 200 }), { min: 1, max: 30 })),
	/** For a service that only lets in apps a person registers there: how that goes, and what Pi asks for with it. */
	app: opt(
		obj({
			console: str({ max: 2000 }),
			steps: arr(Words, { max: 8 }),
			secret: oneOf("none", "optional", "needed"),
			scopes: arr(str({ min: 1, max: 200 }), { max: 30 }),
			/** What sending needs beyond them: asked for only when a person switches it on. */
			sendScopes: opt(arr(str({ min: 1, max: 200 }), { min: 1, max: 30 })),
			/** Where one signs in, for a service without an MCP server that says so itself. */
			authorize: opt(str({ max: 2000 })),
			token: opt(str({ max: 2000 })),
			/** Whether the service knows PKCE. */
			pkce: opt(bool()),
		}),
	),
});
const Servers = obj({
	$schema: opt(str()),
	mcpServers: map(obj({ type: oneOf("streamable-http"), url: str({ max: 2000 }), extensions: opt(map(unknown())) })),
});

const Path = str({ min: 1, max: 300 });
const Result = obj({
	view: oneOf("page", "list", "table", "record"),
	heading: opt(Words),
	/** The list in the answer, left out where the answer is the one thing itself. */
	items: opt(Path),
	title: opt(Path),
	link: opt(Path),
	text: opt(Path),
	/** The element of `text` that holds the text itself, where the service wraps it. */
	inside: opt(str({ min: 1, max: 40 })),
	fields: opt(arr(obj({ path: Path, label: Words, as: opt(As), values: opt(map(Words)) }), { max: 12 })),
});
/** One line under a call: how long a text of it is, or words that hold for it. */
const Fact = obj({
	path: Path,
	count: opt(oneOf("characters", "x")),
	max: opt(int({ min: 1 })),
	words: opt(Words),
	/** Instead of `words` when the text has a link in it. */
	withLink: opt(Words),
});
function factOf({ count, max, path, withLink, words }: Static<typeof Fact>, args: unknown): Words[] {
	const [text] = at(args, path);
	if (typeof text !== "string") return [];
	const said = withLink && hasLink(text) ? withLink : words;
	if (!count) return said ? [said] : [];
	const long = counted(text, count);
	return [
		max === undefined
			? { en: `${long} characters`, de: `${long} Zeichen`, es: `${long} caracteres` }
			: {
					en: `${long} of ${max} characters`,
					de: `${long} von ${max} Zeichen`,
					es: `${long} de ${max} caracteres`,
				},
	];
}
const Action = obj({
	title: opt(Words),
	/** Stricter than what the person may choose without a pack. There is no word for looser. */
	rule: opt(oneOf("ask", "never")),
	names: opt(arr(Path, { max: 10 })),
	fields: opt(arr(CardField, { max: 100 })),
	facts: opt(arr(Fact, { max: 5 })),
	result: opt(Result),
});
type Action = Static<typeof Action>;
const Cards = obj({ version: int({ min: 1, max: 1 }), actions: map(Action) });

export interface Skill {
	/** The pack's name and the skill's: `notion:notion-pages`. */
	readonly id: string;
	readonly description: string;
	readonly text: string;
}
export type PackApp = NonNullable<Static<typeof Ours>["app"]>;
export interface Pack {
	readonly name: string;
	readonly title: string;
	readonly line?: Words;
	/** Calls to a REST API that Pi makes itself. */
	readonly rest?: Rest;
	readonly version: string;
	readonly hosts: readonly string[];
	/** The address of its MCP server, `""` without one. */
	readonly mcp: string;
	readonly app?: PackApp;
	readonly scopes?: readonly string[];
	readonly links: readonly string[];
	readonly prompts: readonly Words[];
	readonly notes: readonly Words[];
	readonly actions: { readonly [tool: string]: Action };
	readonly skills: readonly Skill[];
}

class Unfit extends Error {}
const no = (why: string): never => {
	throw new Unfit(why);
};

function json<T extends Schema>(files: PackFiles, path: string, schema: T): Static<T> {
	const text = files[path] ?? no(`${path} is missing`);
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		no(`${path} is no JSON`);
	}
	return checked(value, path, schema);
}
function checked<T extends Schema>(value: unknown, path: string, schema: T): Static<T> {
	const wrong = checkValue(schema, value as JsonValue);
	return wrong === undefined ? (value as Static<T>) : no(`${path}${wrong}`);
}

/** A skill in the Agent Skills format. What it says beyond a name, a description and its text changes nothing here. */
function skillOf(pack: string, folder: string, file: string): Skill {
	const [, head, text] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(file) ?? no(`${folder} has no frontmatter`);
	const said = (name: string) => {
		const line = new RegExp(`^${name}:[ \\t]*(.+)$`, "m").exec(head ?? "")?.[1]?.trim() ?? "";
		return /^"(.*)"$|^'(.*)'$/.exec(line)?.slice(1).find(Boolean) ?? line;
	};
	const description = said("description");
	if (said("name") !== folder || folder.length > 64) no(`skills/${folder} isn't called like its folder`);
	if (description === "" || description.length > 1024)
		no(`skills/${folder} needs a description of up to 1024 characters`);
	if (!text?.trim() || text.length > 20_000) no(`skills/${folder} needs a text of up to 20,000 characters`);
	return { id: `${pack}:${folder}`, description: plain(description, 1024), text: text!.trim() };
}

const isPublic = (url: string): boolean => {
	try {
		return publicUrl(url).protocol === "https:";
	} catch {
		return false;
	}
};

/** The pack in `files`. Throws what is wrong with it. */
export function readPack(files: PackFiles): Pack {
	const { extensions, name, version, ...manifest } = json(files, "plugin.json", Manifest);
	if (manifest.$schema !== PLUGIN_SCHEMA) no("plugin.json names another format");
	if (!NAME.test(name)) no("plugin.json: the name is lowercase words with hyphens between them");
	const {
		app,
		line,
		links = [],
		notes = [],
		prompts = [],
		scopes,
		title = name,
	} = checked(extensions[EXTENSION], `plugin.json: ${EXTENSION}`, Ours);
	if (!links.every((host) => HOST.test(host))) no("plugin.json: links are names of hosts");
	const rest = files["actions.json"] === undefined ? undefined : json(files, "actions.json", Actions);
	const wrong = rest && wrongIn(rest);
	if (wrong !== undefined) no(`actions.json: ${wrong}`);
	const hosts =
		rest && files["mcp.json"] === undefined
			? [hostOf(rest.server.url)]
			: Object.values(json(files, "mcp.json", Servers).mcpServers).map(({ url }) =>
					URL.parse(url)?.protocol === "https:" ? hostOf(url) : no("mcp.json: a server has an https address"),
				);
	if (hosts.length === 0 && !rest) no("mcp.json names no server");
	const mcp =
		files["mcp.json"] === undefined ? "" : Object.values(json(files, "mcp.json", Servers).mcpServers)[0]!.url;
	if (files["mcp.json"] !== undefined && rest && !hosts.includes(hostOf(rest.server.url)))
		no("actions.json: the server is another one than in mcp.json");
	if (app) {
		const plain = [app.console, app.authorize, app.token].every((url) => url === undefined || isPublic(url));
		if (!plain) no("plugin.json: the app's addresses are public https ones");
		if ([...app.scopes, ...(app.sendScopes ?? [])].some((scope) => /\s/.test(scope)))
			no("plugin.json: each of the app's scopes stands alone");
		const alone = mcp === "";
		if (alone !== (app.authorize !== undefined) || alone !== (app.token !== undefined))
			no("plugin.json: the app names where one signs in when there is no MCP server that does");
	}
	if (scopes && (app || mcp === "")) no("plugin.json: scopes are for an MCP server where Pi registers itself");
	if (scopes?.some((scope) => /\s/.test(scope))) no("plugin.json: each of the scopes stands alone");
	const { actions } = files["cards.json"] === undefined ? { actions: {} } : json(files, "cards.json", Cards);
	const skills: Skill[] = [];
	for (const [path, file] of Object.entries(files)) {
		if (path === "plugin.json" || path === "mcp.json" || path === "cards.json" || path === "LICENSE") continue;
		if (path === "actions.json") continue;
		const folder = /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1];
		if (!folder || !NAME.test(folder)) no(`${path} doesn't belong into a pack: it holds data and skills only`);
		skills.push(skillOf(name, folder!, file));
	}
	return {
		name,
		title: plain(title, 80),
		version,
		hosts,
		mcp,
		links,
		notes,
		prompts,
		actions,
		skills,
		...(line ? { line } : {}),
		...(rest ? { rest } : {}),
		...(app ? { app } : {}),
		...(scopes ? { scopes } : {}),
	};
}

/** Where a pack with actions of its own is found by its name: no host is written like this. */
const named = (pack: string) => `pack ${pack}`;
export const packFor = (
	packs: ReadonlyMap<string, Pack>,
	{ pack, url }: Pick<Added, "pack" | "url">,
): Pack | undefined => packs.get(pack === undefined ? hostOf(url) : named(pack));

/** The services a pack brings: by its actions alone, or by saying what signing in there takes. */
export const servicesOf = (packs: ReadonlyMap<string, Pack>): PackService[] =>
	[...packs]
		.filter(
			([key, { app, mcp, name, scopes }]) =>
				key === named(name) || ((app ?? scopes) !== undefined && key === hostOf(mcp)),
		)
		.map(([, { app, line, mcp, name, notes, rest, title }]) => ({
			pack: name,
			mcp: mcp !== "",
			title,
			url: mcp || (rest?.server.url ?? ""),
			notes: [...notes],
			...(line ? { line } : {}),
			...(app ? { app: { console: app.console, steps: [...app.steps], secret: app.secret } } : {}),
		}));

/** The registry's value: the packs by host, the first for a host or name alone. */
export function byHost(
	table: RegistryTable<readonly PackFiles[]>,
	{ report }: Pick<ComposeContext, "report">,
	ours: string,
): ReadonlyMap<string, Pack> {
	const packs = new Map<string, Pack>();
	const names = new Map<string, string>();
	const rows = [...table].sort((a, b) => Number(b.plugin === ours) - Number(a.plugin === ours));
	for (const { plugin, value } of rows)
		for (const files of value) {
			let pack: Pack;
			try {
				pack = readPack(files);
			} catch (error) {
				report({ message: `a connector pack was left out: ${(error as Error).message}`, plugins: [plugin] });
				continue;
			}
			const other = names.get(pack.name) ?? pack.hosts.map((host) => packs.get(host)?.name).find(Boolean);
			if (other !== undefined) {
				report({ message: `the connector pack "${pack.name}" is there already`, plugins: [plugin] });
				continue;
			}
			names.set(pack.name, plugin);
			for (const host of pack.hosts) packs.set(host, pack);
			if (pack.rest && pack.mcp === "") packs.set(named(pack.name), pack);
		}
	return packs;
}

export const infoOf = ({ name, prompts, skills, version }: Pack): PackInfo => ({
	name,
	version,
	prompts: [...prompts],
	skills: skills.map(({ description, id }) => ({ id, description })),
});

const actionOf = (pack: Pack | undefined, tool: string): Action | undefined =>
	pack && Object.hasOwn(pack.actions, tool) ? pack.actions[tool] : undefined;

/**
 * A service's tools under its pack. One the pack switches off isn't there; one it wants asked about no longer counts as
 * just reading, so nobody can allow it for good. The pack's words go into the mark: when they change, so does what a
 * person allowed, and they are asked again.
 */
export function under(pack: Pack | undefined, tools: readonly ServiceTool[]): ServiceTool[] {
	return tools.flatMap((tool) => {
		const action = actionOf(pack, tool.name);
		if (!action) return [tool];
		if (action.rule === "never") return [];
		const mark = createHash("sha256")
			.update(same([tool.mark, action]))
			.digest("base64url");
		return [{ ...tool, reads: tool.reads && action.rule === undefined, mark }];
	});
}

const MOST_FIELDS = 200;
/** The names a service's own schema has for the fields that are in `value`. */
function titles(schema: unknown, value: unknown): CardField[] {
	const found = new Map<string, CardField>();
	const follow = (from: unknown, key: string): Record<string, unknown> | undefined => {
		let now = from;
		for (let hops = 0; hops < 8 && isRecord(now); hops++) {
			if (typeof now.$ref === "string") {
				const [root, ...names] = now.$ref.split("/");
				now = root === "#" ? names.reduce<unknown>((one, name) => own(one, name), schema) : undefined;
				continue;
			}
			if (own(now, key) !== undefined) return now;
			const parts = [now.anyOf, now.oneOf, now.allOf].find(Array.isArray) as unknown[] | undefined;
			now = parts?.map((part) => follow(part, key)).find(Boolean);
		}
		return undefined;
	};
	const walk = (from: unknown, one: unknown, path: string, depth: number) => {
		if (depth > 8 || found.size >= MOST_FIELDS) return;
		if (Array.isArray(one)) {
			const items = follow(from, "items")?.items;
			if (items !== undefined) for (const inner of one.slice(0, 50)) walk(items, inner, path, depth + 1);
			return;
		}
		if (!isRecord(one)) return;
		for (const [name, inner] of Object.entries(one)) {
			if (name.includes(".")) continue;
			const properties = follow(from, "properties")?.properties;
			const next = own(properties, name);
			if (next === undefined) continue;
			const here = path === "" ? name : `${path}.${name}`;
			const title = isRecord(next) ? plain(next.title, 80) : "";
			if (title !== "" && here.length <= 300 && found.size < MOST_FIELDS)
				found.set(here, { path: here, label: { en: title } });
			walk(next, inner, here, depth + 1);
		}
	};
	walk(schema, value, "", 0);
	return [...found.values()];
}
const own = (value: unknown, name: string): unknown =>
	isRecord(value) && Object.hasOwn(value, name) ? value[name] : undefined;

/** What names a thing in most services. */
const NAMES = ["title", "name", "subject", "summary", "properties.title", "properties.Name", "query", "url"];

/** The card for a call, from what the service lists of the tool now and its pack. */
export function cardOf(
	{ title, url }: Pick<Added, "title" | "url">,
	pack: Pack | undefined,
	tool: ServiceTool,
	args: Readonly<Record<string, unknown>>,
): Card {
	const action = actionOf(pack, tool.name);
	const name = tool.name.toLowerCase();
	const first = plain(title, 80).toLowerCase().split(" ")[0] ?? "";
	const bare = first !== "" && /^[-_./:]./.test(name.slice(first.length)) && name.startsWith(first);
	const own = tool.title || spoken(bare ? tool.name.slice(first.length + 1) : tool.name);
	const fields = (action?.fields ?? []).filter(({ path }) => at(args, path).length > 0);
	const known = new Set(fields.map(({ path }) => path));
	const facts = (action?.facts ?? []).flatMap((fact) => factOf(fact, args));
	return {
		title,
		host: hostOf(url),
		heading: action?.title ?? { en: own.slice(0, 200) },
		names: [...(action?.names ?? NAMES)],
		fields: [...fields, ...titles(tool.inputSchema, args).filter(({ path }) => !known.has(path))],
		...(facts.length > 0 ? { facts } : {}),
	};
}

const MOST_ITEMS = 50;
const MOST_TEXT = 20_000;
const MOST_VALUE = 300;

/** The answer as data: as the service structured it, else the JSON it wrote as text. */
function dataOf(result: Readonly<Record<string, unknown>>): unknown {
	if (isRecord(result.structuredContent)) return result.structuredContent;
	for (const part of Array.isArray(result.content) ? result.content : [])
		if (isRecord(part) && typeof part.text === "string")
			try {
				return JSON.parse(part.text);
			} catch {
				// Words, not data.
			}
	return undefined;
}

const wordsOf = (value: unknown): string => {
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	return Array.isArray(value) ? value.map(wordsOf).filter(Boolean).join(", ") : "";
};
const firstOf = (from: unknown, path: string | undefined) => (path ? wordsOf(at(from, path)[0]) : "");

/** An address on a host the pack names, over https. */
export function linkOf(value: string, links: readonly string[]): string | undefined {
	const url = URL.parse(value);
	return url?.protocol === "https:" && url.username === "" && url.password === "" && links.includes(url.host)
		? url.href
		: undefined;
}

/** A result as the chat shows it, `undefined` without a pack's view or when nothing of it is there. */
export function viewOf(
	{ service, title, url }: Pick<Added, "service" | "title" | "url">,
	pack: Pack | undefined,
	tool: string,
	result: Readonly<Record<string, unknown>>,
): View | undefined {
	const action = actionOf(pack, tool);
	const wanted = action?.result;
	const data = wanted && result.isError !== true ? dataOf(result) : undefined;
	if (!pack || !wanted || data === undefined) return undefined;
	const all = wanted.items ? at(data, wanted.items).flat() : [data];
	let cut = false;
	const items = all.slice(0, MOST_ITEMS).flatMap((one): ViewItem[] => {
		let text = firstOf(one, wanted.text);
		if (wanted.inside) {
			const [open, close] = [`<${wanted.inside}>`, `</${wanted.inside}>`];
			const from = text.indexOf(open);
			const to = text.lastIndexOf(close);
			if (from >= 0 && to > from) text = text.slice(from + open.length, to).trim();
		}
		if (text.length > MOST_TEXT) cut = true;
		const link = linkOf(firstOf(one, wanted.link), pack.rest ? [...pack.links, hostOf(url)] : pack.links);
		const said = new Set<string>();
		const fields = (wanted.fields ?? []).flatMap(({ as, label, path, values }) => {
			const value = wordsOf(at(one, path)).slice(0, MOST_VALUE);
			// Of several fields with one label the first that is there; a day nobody set, as MySQL writes it, isn't.
			if (value === "" || said.has(label.en) || (as === "date" && value.startsWith("0000-00-00"))) return [];
			said.add(label.en);
			const words = values && Object.hasOwn(values, value) ? values[value] : undefined;
			return [{ label, value, ...(as ? { as } : {}), ...(words ? { words } : {}) }];
		});
		const name = plain(firstOf(one, wanted.title), MOST_VALUE);
		if (name === "" && text === "" && link === undefined && fields.length === 0) return [];
		return [{ title: name, fields, ...(link ? { link } : {}), ...(text ? { text: text.slice(0, MOST_TEXT) } : {}) }];
	});
	// A search that found nothing says so; an answer of another shape than the pack thinks shows nothing.
	if (items.length === 0 && !(wanted.items && Array.isArray(at(data, wanted.items)[0]) && all.length === 0))
		return undefined;
	return {
		view: wanted.view,
		service,
		title,
		host: hostOf(url),
		heading: wanted.heading ?? action?.title ?? { en: spoken(tool) },
		items,
		count: all.length,
		cut,
	};
}
