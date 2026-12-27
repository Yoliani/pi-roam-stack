// How long a post is as X counts it: https://docs.x.com/fundamentals/counting-characters
const LINK_COUNTS = 23;
const EMOJI = /\p{Emoji_Presentation}|\ufe0f|\u20e3|\p{Regional_Indicator}/u;
/** X makes a link of a bare `example.com` too. Rather one too many: what a link costs must not be missed. */
const LINKS =
	/(?<![@\w$.-])(?:https?:\/\/)?(?:[\p{L}\d](?:[\p{L}\d-]*[\p{L}\d])?\.)+\p{L}{2,}(?::\d+)?(?:[/?#][^\s]*[^\s.,;:!?'"“”)\]»])?\/?/giu;

const isLight = (point: number) =>
	point <= 4351 ||
	(point >= 8192 && point <= 8205) ||
	(point >= 8208 && point <= 8223) ||
	(point >= 8242 && point <= 8247);

const pieces = new Intl.Segmenter("en", { granularity: "grapheme" });
function plainly(text: string): number {
	let sum = 0;
	for (const { segment } of pieces.segment(text))
		sum += EMOJI.test(segment)
			? 2
			: [...segment].reduce((all, one) => all + (isLight(one.codePointAt(0) ?? 0) ? 1 : 2), 0);
	return sum;
}

export const hasLink = (text: string): boolean => text.search(LINKS) >= 0;

export function countedByX(text: string): number {
	const said = text.normalize("NFC");
	return plainly(said.replace(LINKS, "")) + LINK_COUNTS * (said.match(LINKS)?.length ?? 0);
}
/** The characters a person would count. */
export const counted = (text: string, by: "characters" | "x"): number =>
	by === "x" ? countedByX(text) : [...text].length;
