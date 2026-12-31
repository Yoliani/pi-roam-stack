// What a file's preview will be, from its name alone: so its card has its size before anything is read, and nothing
// moves once it is.

export const LIMITS = {
	/** The largest picture read, in bytes, and the most pixels one may have: decoded, each takes four bytes. */
	picture: 20_000_000,
	pixels: 64_000_000,
	/** The largest video a frame is taken of, in bytes: only parts of it are fetched. And how long that may take. */
	video: 1_000_000_000,
	videoMs: 10_000,
	/** How much of a text is read. */
	text: 16_384,
	/** The largest PDF read to count its pages. */
	pdf: 8_000_000,
	/** The files of one message that get a preview; the others keep their chip. */
	files: 12,
} as const;

/** The lines of a text a card may show, and the most of each. */
const LINES = 12;
const LINE = 160;

/** `picture`: drawn; `video`: one frame of it; `text`: its first lines; `plain`: icon, name and size. */
export type Look = "picture" | "video" | "text" | "plain";

/** An SVG is among them: in an `img` its scripts don't run and it loads nothing. */
const PICTURES = new Set("png jpg jpeg gif webp avif bmp ico svg heic heif".split(" "));
/** The videos browsers play. */
const VIDEOS = new Set(["mp4", "m4v", "mov", "webm"]);
/** Never text. Any other name may be: its first bytes say. */
const PLAIN = new Set(
	(
		"pdf zip gz tgz tar bz2 xz 7z rar dmg pkg iso jar apk exe dll so dylib bin wasm class o a " +
		"mp3 m4a aac wav flac ogg oga opus aiff ogv avi mkv " +
		"doc docx xls xlsx ppt pptx odt ods odp pages numbers key epub " +
		"ttf otf woff woff2 tif tiff psd ai sketch fig sqlite db parquet pyc"
	).split(" "),
);

export function extensionOf(name: string): string {
	const dot = name.lastIndexOf(".");
	return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function lookOf(name: string): Look {
	const extension = extensionOf(name);
	if (VIDEOS.has(extension)) return "video";
	return PICTURES.has(extension) ? "picture" : PLAIN.has(extension) ? "plain" : "text";
}

/** The first lines `bytes` say, the start of a file (`whole`: all of it); none where they are no text. */
export function linesOf(bytes: Uint8Array, whole: boolean): readonly string[] | undefined {
	if (bytes.includes(0)) return undefined;
	let text: string;
	try {
		// `stream`: the cut may fall inside a character.
		text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: !whole });
	} catch {
		return undefined;
	}
	const lines = text.split(/\r\n|\n|\r/, LINES).map((line) => line.slice(0, LINE).replaceAll("\t", "  "));
	while (lines.length > 0 && lines.at(-1)?.trim() === "") lines.pop();
	return lines;
}
