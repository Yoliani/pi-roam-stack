// What a connector pack adds to a service: words for its actions, a view of their results, and skills. All of it is
// data. Pi's server reads a pack, checks it (`server/packs.ts`) and hands out only what is here.
import { arr, bool, int, map, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";

/** Words people read. A service's own come in the one language it has. */
const Said = str({ min: 1, max: 200 });
export const Words = obj({ en: Said, de: opt(Said), es: opt(Said) });
export type Words = Static<typeof Words>;

/** How a text is drawn; `number` and `amount` (of money) in the reader's way of writing them. Whatever it is, all of it is there. */
export const As = oneOf("text", "markdown", "link", "date", "code", "number", "amount");
export type As = Static<typeof As>;

/**
 * One field of a call. `path`: the names down to it, with dots between them; a list adds none, so `pages.content` is
 * every page's.
 */
export const CardField = obj({
	path: str({ min: 1, max: 300 }),
	label: opt(Words),
	as: opt(As),
	/** Words for fixed values. The value itself stays beside them. */
	values: opt(map(Words)),
	/** Not what a person decides by: it stands in one small line with the others of its kind. Never left out. */
	minor: opt(bool()),
});
export type CardField = Static<typeof CardField>;

/**
 * How a call is shown to the person who says yes to it. Pi's server makes it from what the service and its pack say, and
 * a yes names it: one that was shown another way doesn't count. It never decides whether a field is shown: all are.
 */
export const Card = obj({
	/** The service and its server, `""` for a built-in one. */
	title: str(),
	host: str(),
	/** What the call does. */
	heading: Words,
	/** The fields that name what it is about, the first there is. */
	names: arr(str()),
	/** In their order. A field that isn't here comes after them, under its own name. */
	fields: arr(CardField),
	/** What else a person should know before they say yes, such as how long it is and what it costs. */
	facts: opt(arr(Words)),
});
export type Card = Static<typeof Card>;

/** `words`: what the value means, where the pack says so. */
export const Shown = obj({ label: Words, value: str(), as: opt(As), words: opt(Words) });
export type Shown = Static<typeof Shown>;
/** One thing of a result. */
export const ViewItem = obj({
	title: str(),
	/** Its page at the service, only ever on a host the pack names. */
	link: opt(str()),
	text: opt(str()),
	fields: arr(Shown),
});
export type ViewItem = Static<typeof ViewItem>;
/** A result as the chat shows it. */
export const View = obj({
	view: oneOf("page", "list", "table", "record"),
	service: str(),
	title: str(),
	host: str(),
	heading: Words,
	items: arr(ViewItem),
	/** How many there are at the service's word, more than `items` when they were too many. */
	count: int(),
	/** Whether a text was too long to keep whole. */
	cut: bool(),
});
export type View = Static<typeof View>;

/** What the page and the agents see of an account's pack. */
export const PackInfo = obj({
	name: str(),
	version: str(),
	skills: arr(obj({ id: str(), description: str() })),
	prompts: arr(Words),
});
export type PackInfo = Static<typeof PackInfo>;

/** `parent_page-id` and `parentPageId` as words. */
export function spoken(name: string): string {
	const words = name
		.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
		.replace(/[\s_\-./:]+/g, " ")
		.trim()
		.toLowerCase();
	return words === "" ? name : words[0]!.toUpperCase() + words.slice(1);
}

/** The names in `value` down a path; lists on the way open up. */
export function at(value: unknown, path: string): unknown[] {
	let all: unknown[] = [value];
	for (const name of path.split("."))
		all = all
			.flatMap((one) => (Array.isArray(one) ? one : [one]))
			.flatMap((one) =>
				typeof one === "object" && one !== null && Object.hasOwn(one, name)
					? [(one as Record<string, unknown>)[name]]
					: [],
			);
	return all;
}

/** Characters that turn text around or can't be seen, in sight: a person must see what goes out. */
export const visible = (text: string): string =>
	text.replace(
		/[\u202a-\u202e\u2060-\u2069\u200b\u00ad\ufeff\u{e0000}-\u{e007f}]|(?![\t\n\r])\p{Cc}/gu,
		(one) => `⟨U+${one.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`,
	);
