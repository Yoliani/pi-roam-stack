// A project's look, the icon and colour a person gave it. Pure, so every rule is tested without a page.
//
// A look is kept for each project a row stands for, by the project's id on its own Pi: joined later, a row takes the
// look of the first that has one, and put apart each has its own again.

/** A look as it is kept; `""`: none. What a version doesn't know it keeps and draws as none. */
export type Look = {
	/** `icon:rocket-launch`, `emoji:🌱` or `letters:AB`. */
	readonly icon: string;
	/** One of `TINTS`. */
	readonly color: string;
};
export type Kept = Look & { readonly project: string };

export const NO_LOOK: Look = { icon: "", color: "" };

/** The colours, in the order they are offered. Each is a hue: the theme gives the lightness (`project-icon.module.css`). */
export const TINTS = ["red", "orange", "yellow", "olive", "green", "teal", "blue", "indigo", "purple", "pink"] as const;
export type Tint = (typeof TINTS)[number];

/** The most looks kept; the ones chosen longest ago go first. */
export const MOST = 1_000;

const isLook = ({ icon, color }: Look) => icon !== "" || color !== "";

/** The look of the row that stands for `projects`: that of the first with one. */
export function lookOf(kept: readonly Kept[], projects: readonly string[]): Look | undefined {
	for (const project of projects) {
		const found = kept.find((each) => each.project === project);
		if (found !== undefined && isLook(found)) return found;
	}
	return undefined;
}

/** What is kept once all of `projects` have `look`. */
export function withLook(kept: readonly Kept[], projects: readonly string[], { icon, color }: Look): Kept[] {
	const others = kept.filter(({ project }) => !projects.includes(project));
	const theirs = isLook({ icon, color }) ? projects.map((project) => ({ project, icon, color })) : [];
	return [...others, ...theirs].slice(-MOST);
}

/** What is kept before one of `projects` leaves their row: those with no look of their own keep the row's. */
export function beforeApart(kept: readonly Kept[], projects: readonly string[]): readonly Kept[] {
	const look = lookOf(kept, projects);
	const without = projects.filter((project) => lookOf(kept, [project]) === undefined);
	return look === undefined || without.length === 0 ? kept : withLook(kept, without, look);
}

/** An icon as it is drawn. */
export type Drawn =
	| { readonly kind: "icon"; readonly name: string }
	| { readonly kind: "emoji" | "letters"; readonly text: string };

export function drawnOf(icon: string): Drawn | undefined {
	const [, kind, text] = /^(icon|emoji|letters):(.+)$/su.exec(icon) ?? [];
	if (text === undefined) return undefined;
	if (kind === "icon") return { kind, name: text };
	return kind === "emoji" || kind === "letters" ? { kind, text } : undefined;
}

export const tintOf = (color: string): Tint | undefined => TINTS.find((each) => each === color);

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)/u;

/** The icon that typed `text` means: its last emoji, else its first two letters or digits; `""`: neither. */
export function iconOfText(text: string): string {
	const parts = [...graphemes.segment(text)].map(({ segment }) => segment);
	const emoji = parts.findLast((part) => EMOJI.test(part));
	// A family of many people is one emoji of many characters: longer ones than any known are no emoji.
	if (emoji !== undefined && emoji.length <= 32) return `emoji:${emoji}`;
	const letters = parts.filter((part) => /^[\p{L}\p{N}]/u.test(part) && part.length <= 4).slice(0, 2);
	return letters.length === 0 ? "" : `letters:${letters.join("")}`;
}

// A project's description, what the person wrote it is for. It is kept apart from the look, under a key of its own, so
// that a version without descriptions reads the looks as it did. A row takes the description of the first of its
// projects that has one.

export type Described = { readonly project: string; readonly description: string };

/** The longest description. */
export const DESCRIPTION_MAX = 200;

/** The description of the row that stands for `projects`; `""`: none. */
export function descriptionOf(kept: readonly Described[], projects: readonly string[]): string {
	for (const project of projects) {
		const found = kept.find((each) => each.project === project);
		if (found !== undefined && found.description !== "") return found.description;
	}
	return "";
}

/** What is kept once all of `projects` have `description`. */
export function withDescription(
	kept: readonly Described[],
	projects: readonly string[],
	description: string,
): Described[] {
	const others = kept.filter(({ project }) => !projects.includes(project));
	const theirs = description === "" ? [] : projects.map((project) => ({ project, description }));
	return [...others, ...theirs].slice(-MOST);
}

/** What is kept before one of `projects` leaves their row: those with no description of their own keep the row's. */
export function describedBeforeApart(kept: readonly Described[], projects: readonly string[]): readonly Described[] {
	const description = descriptionOf(kept, projects);
	const without = projects.filter((project) => descriptionOf(kept, [project]) === "");
	return description === "" || without.length === 0 ? kept : withDescription(kept, without, description);
}
