// A service with a REST API and no MCP server, or one that lacks an action: a pack's `actions.json` says which calls there
// are, as data. Pi builds each from checked inputs and sends it to the one host the person confirmed, with a key only the
// server sees. An input fills its own spot in the path, the query or the body, and nothing else.
import { createHash } from "node:crypto";
import {
	arr,
	bool,
	type JsonValue,
	lit,
	map,
	num,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { type Added, isKeyHeader } from "../added.ts";
import type { ServiceTool } from "../contract.ts";
import { counted } from "../count.ts";
import { isRecord } from "../json.ts";
import { at } from "../pack.ts";
import { plain } from "./directory.ts";
import { publicFetch, publicUrl } from "./net.ts";

const MOST_BYTES = 2 * 1024 * 1024;
const MOST_ITEMS = 100;
const MOST_ANSWER = 200_000;
const MOST_INPUT = 100_000;
const ANSWER_MS = 60_000;

const Input = obj({
	in: oneOf("path", "query", "body"),
	/** Its name at the service, when that is another one. In a body, dots go down. */
	name: opt(str({ min: 1, max: 200 })),
	type: oneOf("string", "integer", "number", "boolean"),
	description: str({ min: 1, max: 600 }),
	required: opt(bool()),
	/** The least and the most: of a number itself, of a text its length. */
	min: opt(num()),
	max: opt(num()),
	/** How the length of a text is counted, when that isn't by its letters. */
	count: opt(oneOf("x")),
	/** A day, as 2026-01-31. */
	date: opt(bool()),
	/** The words to choose from, and what the service gets for each. */
	values: opt(map(str({ max: 200 }))),
	/** How the service wants a text written, so that it shows as the person read it. */
	format: opt(oneOf("linkedin")),
	/** What stands around it at the service, such as `status_id is {value}`. */
	as: opt(str({ min: 1, max: 200 })),
});
type Input = Static<typeof Input>;

const RestAction = obj({
	group: oneOf("read", "write", "send", "delete"),
	method: oneOf("GET", "POST", "PUT", "PATCH", "DELETE"),
	path: str({ min: 1, max: 300 }),
	title: str({ min: 1, max: 200 }),
	description: str({ min: 1, max: 4000 }),
	inputs: opt(map(Input)),
	/** What always goes along. */
	query: opt(map(str({ max: 200 }))),
	body: opt(map(unknown())),
	/** What of the answer is passed on; all of it when this is left out. */
	answer: opt(
		obj({
			/** Where the one thing is in it. */
			thing: opt(str({ min: 1, max: 200 })),
			/** The list in it, and how many there are in all. */
			items: opt(str({ min: 1, max: 200 })),
			total: opt(str({ min: 1, max: 200 })),
			/** What stands in a header instead of the body: the name it gets, and the header's. */
			headers: opt(map(str({ min: 1, max: 100 }))),
			/** The names to keep of each thing. */
			fields: opt(arr(str({ min: 1, max: 100 }), { max: 100 })),
			/** A thing's page, such as `/invoices/{id}`, or a whole https address: it becomes the thing's `url`. */
			link: opt(str({ min: 1, max: 300 })),
		}),
	),
});
export type RestAction = Static<typeof RestAction>;

export const Actions = obj({
	version: lit(1),
	server: obj({
		/** The API's address. */
		url: str({ max: 2000 }),
		accept: opt(oneOf("application/json", "application/ld+json")),
		headers: opt(map(str({ max: 200 }))),
		/** Where the service says who signed in: `{me}` in an action's fixed `body` becomes that. Also tells whether the sign-in works. */
		me: opt(obj({ path: str({ min: 1, max: 300 }), field: str({ min: 1, max: 100 }) })),
	}),
	actions: map(RestAction),
});
export type Rest = Static<typeof Actions>;

const NAME = /^[a-zA-Z][\w-]{0,63}$/;
const PATH = /^(\/(\{\w+\}|[\w.~:-]+))+$/;
const dotted = (path: string) => path.split("/").some((part) => /^\.+$/.test(part));
const spots = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name ?? "");

/** What is wrong with a pack's actions beyond their form, `undefined` for nothing. */
export function wrongIn({ actions, server }: Rest): string | undefined {
	const { headers = {}, me, url } = server;
	try {
		if (publicUrl(url).search !== "") return "server.url has no query";
	} catch {
		return "server.url is a public https address";
	}
	for (const [name, value] of Object.entries(headers))
		if (!isKeyHeader({ name, before: value }) || /^authorization$/i.test(name))
			return `server.headers can't set ${name}`;
	if (me && (!PATH.test(me.path) || dotted(me.path) || spots(me.path).length > 0))
		return "server.me.path is a plain path";
	if (Object.keys(actions).length === 0) return "there are no actions";
	for (const [name, action] of Object.entries(actions)) {
		const { answer, group, inputs = {}, method, path } = action;
		const no = (why: string) => `${name}: ${why}`;
		if (!NAME.test(name)) return no("a name is letters, digits, - and _");
		if ((method === "GET") !== (group === "read")) return no("GET is for reading, and only GET is");
		if (method === "DELETE" && group !== "delete") return no("DELETE deletes");
		if (!PATH.test(path) || dotted(path)) return no("the path is a plain one with {inputs} as whole parts");
		const inPath = Object.keys(inputs).filter((one) => inputs[one]?.in === "path");
		const wanted = spots(path);
		if (new Set(wanted).size !== wanted.length || [...wanted].sort().join() !== inPath.sort().join())
			return no("the path's {inputs} are its path inputs");
		if (!me && JSON.stringify(action.body ?? {}).includes("{me}")) return no("{me} needs server.me");
		if (method === "GET" && (action.body || Object.values(inputs).some((one) => one.in === "body")))
			return no("GET has no body");
		for (const [key, input] of Object.entries(inputs)) {
			if (!NAME.test(key) || key === "account") return no(`${key} can't be an input's name`);
			if (input.in === "path" && !input.required) return no(`${key} is in the path, so it is required`);
			if (input.as !== undefined && input.as.split("{value}").length !== 2) return no(`${key}.as has one {value}`);
			if (input.format && input.type !== "string") return no(`${key} has a format, so it is a string`);
			if (input.values && input.type !== "string") return no(`${key} has words to choose from, so it is a string`);
			if (/(^|\.)(__proto__|constructor|prototype)(\.|$)/.test(input.name ?? key)) return no(`${key}.name`);
		}
		if (answer?.link !== undefined && !/^(https:\/\/[a-z0-9.-]+)?\/(?!\/)[^\\\s]*$/.test(answer.link))
			return no("a link is a path");
	}
	return undefined;
}

/** The API's one address, whatever a page sent. */
export const baseOf = ({ server }: Rest): string => server.url.replace(/\/$/, "");

const schemaOf = ({ count, date, description, max, min, type, values }: Input): JsonValue => ({
	type,
	description: date ? `${description} A day as YYYY-MM-DD.` : description,
	...(values ? { enum: Object.keys(values) } : {}),
	...(type === "string"
		? { ...(min === undefined ? {} : { minLength: min }), ...(max === undefined || count ? {} : { maxLength: max }) }
		: { ...(min === undefined ? {} : { minimum: min }), ...(max === undefined ? {} : { maximum: max }) }),
});

/** The actions as agents get them. */
export const restTools = ({ actions, server }: Rest): ServiceTool[] =>
	Object.entries(actions).map(([name, action]) => ({
		name,
		title: plain(action.title, 200),
		description: action.description,
		inputSchema: {
			type: "object",
			properties: Object.fromEntries(Object.entries(action.inputs ?? {}).map(([key, one]) => [key, schemaOf(one)])),
			required: Object.entries(action.inputs ?? {}).flatMap(([key, { required }]) => (required ? [key] : [])),
			additionalProperties: false,
		},
		reads: action.group === "read",
		...(action.group === "read" ? {} : { group: action.group }),
		mark: createHash("sha256")
			.update(JSON.stringify([name, action, server]))
			.digest("base64url"),
	}));

/** The input is wrong, in words for the agent. Nothing went out. */
export class WrongInput extends Error {}

function checked(key: string, input: Input, value: unknown): string | number | boolean {
	const no = (why: string): never => {
		throw new WrongInput(`${key} ${why}`);
	};
	const { count, date, max, min, type, values } = input;
	if (type === "string") {
		if (typeof value !== "string") return no("is a text");
		if (values) return Object.hasOwn(values, value) ? value : no(`is one of ${Object.keys(values).join(", ")}`);
		if (date && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value).toJSON()?.startsWith(value)))
			return no("is a day as YYYY-MM-DD");
		const long = count ? counted(value, count) : value.length;
		if (long < (min ?? 0) || long > (max ?? MOST_INPUT))
			return no(`has ${min ?? 0} to ${max ?? MOST_INPUT} characters${count ? `, and this one ${long}` : ""}`);
		return value;
	}
	if (type === "boolean") return typeof value === "boolean" ? value : no("is true or false");
	if (typeof value !== "number" || !Number.isFinite(value) || (type === "integer" && !Number.isSafeInteger(value)))
		return no(type === "integer" ? "is a whole number" : "is a number");
	if (value < (min ?? -Infinity) || value > (max ?? Infinity)) return no(`is from ${min ?? "any"} to ${max ?? "any"}`);
	return value;
}

/**
 * LinkedIn's "little text": reserved characters get a backslash, and a hashtag is written as one, so that the post says
 * what the person read. A mention isn't made: `@` stays a letter.
 * https://learn.microsoft.com/linkedin/marketing/community-management/shares/little-text-format
 */
export function littleText(text: string): string {
	const plainly = (part: string) => part.replace(/[\\|{}@[\]()<>#*_~]/g, "\\$&");
	return text
		.split(/(?<![\p{L}\p{N}_&/#])(#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/u)
		.map((part, at) => (at % 2 ? `{hashtag|\\#|${plainly(part.slice(1))}}` : plainly(part)))
		.join("");
}

/** `{me}` in what a pack wrote itself, never in what an agent or a person did. */
const withMe = (value: unknown, me: string): unknown =>
	typeof value === "string"
		? value.split("{me}").join(me)
		: Array.isArray(value)
			? value.map((one) => withMe(one, me))
			: isRecord(value)
				? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, withMe(one, me)]))
				: value;
const needsMe = ({ body }: RestAction) => JSON.stringify(body ?? {}).includes("{me}");

/** The request for a call, from its inputs. Throws `WrongInput` for anything the pack doesn't name. */
export function requestOf(rest: Rest, tool: string, args: Record<string, unknown>, me = "") {
	const action = Object.hasOwn(rest.actions, tool) ? rest.actions[tool] : undefined;
	if (!action) throw new WrongInput("There is no such action");
	const inputs = action.inputs ?? {};
	const extra = Object.keys(args).find((key) => !Object.hasOwn(inputs, key));
	if (extra !== undefined) throw new WrongInput(`There is no input ${plain(extra, 60)}`);
	const query = new URLSearchParams(action.query ?? {});
	const body = withMe(structuredClone(action.body ?? {}), me) as Record<string, unknown>;
	const inPath = new Map<string, string>();
	for (const [key, input] of Object.entries(inputs)) {
		const given = Object.hasOwn(args, key) ? args[key] : undefined;
		if (given === undefined || given === null) {
			if (input.required) throw new WrongInput(`${key} is missing`);
			continue;
		}
		const plainly = checked(key, input, given);
		const value = input.values
			? (input.values[String(plainly)] ?? "")
			: input.format
				? littleText(String(plainly))
				: plainly;
		// Never a pattern of its own: what is put in may hold a `$`.
		const out = input.as === undefined ? value : input.as.split("{value}").join(String(value));
		const name = input.name ?? key;
		if (input.in === "query") query.append(name, String(out));
		else if (input.in === "path") {
			if (!/^[\w.~:-]{1,200}$/.test(String(out)) || /^\.+$/.test(String(out)))
				throw new WrongInput(`${key} is an id: letters, digits and - only`);
			inPath.set(key, encodeURIComponent(String(out)));
		} else {
			const names = name.split(".");
			const last = names.pop() ?? name;
			let into = body;
			for (const one of names) {
				if (!isRecord(into[one])) into[one] = {};
				into = into[one] as Record<string, unknown>;
			}
			into[last] = out;
		}
	}
	const base = baseOf(rest);
	const url = new URL(`${base}${action.path.replace(/\{(\w+)\}/g, (_all, key: string) => inPath.get(key) ?? "")}`);
	url.search = query.toString();
	return { action, url, body: action.method === "GET" || action.method === "DELETE" ? undefined : body };
}

async function textOf(response: Response): Promise<string | undefined> {
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of response.body ?? []) {
		size += part.byteLength;
		if (size > MOST_BYTES) return undefined;
		parts.push(part);
	}
	return new TextDecoder().decode(Buffer.concat(parts));
}

const said = (text: string, more: Record<string, unknown> = {}) => ({ content: [{ type: "text", text }], ...more });
const failed = (text: string) => said(text, { isError: true });

/** The service no longer takes the key. */
export class Refused extends Error {}

const headersFor = (
	{ server }: Rest,
	{ header }: Pick<Added, "header">,
	key: string,
	more: Record<string, string> = {},
): Record<string, string> => ({
	...server.headers,
	accept: server.accept ?? "application/json",
	...more,
	...(key ? { [header.name]: `${header.before}${key}` } : {}),
});

/** Who signed in, as the service names them; `""` when it doesn't say. */
export async function whoIs(
	rest: Rest,
	added: Pick<Added, "header">,
	key: string,
	signal?: AbortSignal,
): Promise<string> {
	const { me } = rest.server;
	if (!me) return "";
	const late = AbortSignal.timeout(ANSWER_MS);
	const response = await publicFetch(
		new URL(`${baseOf(rest)}${me.path}`),
		{ headers: headersFor(rest, added, key), signal: signal ? AbortSignal.any([signal, late]) : late },
		{ stays: true },
	);
	const text = await textOf(response);
	if (response.status === 401) throw new Refused();
	if (!response.ok || !text) return "";
	try {
		const [id] = at(JSON.parse(text), me.field);
		return typeof id === "string" && /^[\w-]{1,200}$/.test(id) ? id : "";
	} catch {
		return "";
	}
}

/** Sends one call and answers as an MCP tool does. `key` is never in what comes back. */
export async function sendRest(
	rest: Rest,
	added: Pick<Added, "title" | "header">,
	key: string,
	tool: string,
	args: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<Record<string, unknown>> {
	let request: ReturnType<typeof requestOf>;
	try {
		request = requestOf(rest, tool, args);
		if (needsMe(request.action)) {
			const me = await whoIs(rest, added, key, signal);
			if (me === "") return failed(`${added.title} didn't say whose account this is. Nothing was sent.`);
			request = requestOf(rest, tool, args, me);
		}
	} catch (error) {
		if (error instanceof WrongInput) return failed(`${error.message}. Nothing was sent.`);
		throw error;
	}
	const { action, body, url } = request;
	const { title } = added;
	const reads = action.method === "GET";
	const unclear = failed(
		`It isn't clear whether ${title} did this. Don't call it again: tell the person to look there first.`,
	);
	const late = AbortSignal.timeout(ANSWER_MS);
	let response: Response;
	let text: string | undefined;
	try {
		response = await publicFetch(
			url,
			{
				method: action.method,
				headers: headersFor(rest, added, key, body ? { "content-type": "application/json" } : {}),
				...(body ? { body: JSON.stringify(body) } : {}),
				signal: signal ? AbortSignal.any([signal, late]) : late,
			},
			{ stays: true },
		);
		text = await textOf(response);
	} catch (error) {
		signal?.throwIfAborted();
		if (reads) throw error;
		return unclear;
	}
	if (response.status === 401) throw new Refused();
	if (!response.ok) {
		if (!reads && response.status >= 500) return unclear;
		// Its own words may repeat what was sent.
		const words = key && text?.includes(key) ? "" : plain(text, 300);
		return failed(`${title} answered ${response.status}${words ? `: ${words}` : ""}`);
	}
	if (text === undefined) return failed("The answer is too long. Ask for less at a time.");
	return answerOf(action, text, new URL(rest.server.url).origin, response.headers);
}

/** The part of an answer that is passed on. */
export function answerOf(
	{ answer }: RestAction,
	text: string,
	home: string,
	headers = new Headers(),
): Record<string, unknown> {
	let data: unknown;
	try {
		data = text === "" ? {} : JSON.parse(text);
	} catch {
		return failed("The answer wasn't data.");
	}
	const kept = (one: unknown): unknown => {
		if (!isRecord(one)) return one;
		const { fields, link } = answer ?? {};
		const some = fields
			? Object.fromEntries(fields.flatMap((name) => (Object.hasOwn(one, name) ? [[name, one[name]]] : [])))
			: one;
		if (link === undefined) return some;
		const ids = new Map(spots(link).map((name) => [name, Object.hasOwn(one, name) ? one[name] : undefined]));
		if (![...ids.values()].every((id) => typeof id === "number" || typeof id === "string")) return some;
		const path = link.replace(/\{(\w+)\}/g, (_all, name: string) =>
			encodeURIComponent(String(ids.get(name))).replaceAll("%3A", ":"),
		);
		return { ...some, url: path.startsWith("https://") ? path : `${home}${path}` };
	};
	let out: Record<string, unknown>;
	if (answer?.items !== undefined) {
		const [list] = at(data, answer.items);
		if (!Array.isArray(list)) return failed("The answer isn't the list it should be.");
		const total = answer.total === undefined ? undefined : at(data, answer.total)[0];
		out = {
			items: list.slice(0, MOST_ITEMS).map(kept),
			...(typeof total === "number" ? { total } : {}),
			...(list.length > MOST_ITEMS ? { left_out: list.length - MOST_ITEMS } : {}),
		};
	} else {
		const thing = answer?.thing === undefined ? data : at(data, answer.thing)[0];
		const beside = Object.entries(answer?.headers ?? {}).flatMap(([name, header]) => {
			const value = plain(headers.get(header) ?? "", 200);
			return value ? [[name, value]] : [];
		});
		const one = isRecord(thing) ? { ...thing, ...Object.fromEntries(beside) } : thing;
		out = isRecord(one) ? (kept(one) as Record<string, unknown>) : { value: one ?? null };
	}
	const whole = JSON.stringify(out);
	if (whole.length > MOST_ANSWER) return failed("The answer is too long. Ask for less at a time.");
	return said(whole, { structuredContent: out });
}
