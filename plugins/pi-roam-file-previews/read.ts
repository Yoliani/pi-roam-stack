// A file read for its preview: from this browser while it is on its way, else from its machine through Pi's `Files`, as
// the person reading. Of a text only its start is asked for, and a file over its limit isn't read at all.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { Files } from "@earendil-works/pi-roam/v1/files";
import type { PlainAccess } from "@earendil-works/pi-roam/v1/web";
import { extensionOf, LIMITS, linesOf, lookOf } from "./kinds.ts";
import { pagesOf } from "./pdf.ts";
import { type Fit, keepThumb, keptThumb, thumbOf } from "./pictures.ts";
import { frameOf } from "./videos.ts";

/** What a card says in place of a preview. */
export type Why = "tooLarge" | "noPicture" | "noVideo" | "noFile" | "notLoaded";

export type Shown = { readonly size: number } & (
	| {
			readonly kind: "picture";
			/** Its small copy; none while the card is off the screen. */
			readonly url: string | undefined;
			readonly width: number;
			readonly height: number;
			/** A video's length, where it is a frame of one. */
			readonly seconds?: number;
	  }
	| { readonly kind: "text"; readonly lines: readonly string[] }
	| { readonly kind: "plain"; readonly pages?: number | undefined; readonly why?: Why }
);

/** A read's answer, and what lets go of it. */
export type Read = { readonly shown: Shown; readonly drop?: () => void };

type About = { readonly key: string; readonly size: number; readonly isFile: boolean };

export type Source = {
	readonly about: (ctx: Context) => Promise<About>;
	/** Its bytes, or its first `most`; none where they didn't come. */
	readonly bytes: (ctx: Context, most?: number) => Promise<Blob | undefined>;
	/** An address a video is read from in parts, and what lets go of it. */
	readonly address: (ctx: Context) => Promise<{ readonly url: string; readonly drop?: () => void }>;
};

let files = 0;

/** A file the person picked, still in this browser. */
export function ownSource(file: File): Source {
	const key = `own ${++files}`;
	return {
		about: async () => ({ key, size: file.size, isFile: true }),
		bytes: async (_ctx, most) => (most === undefined ? file : file.slice(0, most)),
		address: async () => {
			const url = URL.createObjectURL(file);
			return { url, drop: () => URL.revokeObjectURL(url) };
		},
	};
}

/** The file at `path`, read through `access` to its machine; `place` tells it from the same path elsewhere. */
export function machineSource(
	access: Pick<PlainAccess<typeof Files>, "info" | "download">,
	place: string,
	path: string,
): Source {
	return {
		about: async (ctx) => {
			const { kind, size, modified } = await access.info({ path }, ctx);
			return { key: `${place} ${path} ${modified} ${size}`, size, isFile: kind === "file" };
		},
		bytes: async (ctx, most) => {
			const { url } = await access.download({ path, lasts: "once" }, ctx);
			const headers = most === undefined ? undefined : { Range: `bytes=0-${most - 1}` };
			const answer = await fetch(url, { signal: ctx.abortSignal, ...(headers === undefined ? {} : { headers }) });
			// An empty file has no first bytes to give.
			if (answer.status === 416) return new Blob([]);
			return answer.ok ? await answer.blob() : undefined;
		},
		// For an hour, as each part is a request of its own: `once` answers one alone.
		address: async (ctx) => await access.download({ path, lasts: "hour" }, ctx),
	};
}

/** What `source`, named `name`, shows: a picture to fit `fit`. */
export async function read(source: Source, name: string, fit: Fit, ctx: Context): Promise<Read> {
	const { key, size, isFile } = await source.about(ctx);
	const plain = (why?: Why, pages?: number): Read => ({
		shown: { kind: "plain", size, ...(why === undefined ? {} : { why }), ...(pages === undefined ? {} : { pages }) },
	});
	if (!isFile) return plain("noFile");
	const look = lookOf(name);
	if (look === "picture" || look === "video") {
		if (size > LIMITS[look]) return plain("tooLarge");
		const as = `${fit} ${key}`;
		let copy = keptThumb(as);
		if (copy === undefined) {
			if (look === "video") {
				const { url, drop } = await source.address(ctx);
				try {
					const frame = await frameOf(url, fit, ctx.abortSignal);
					// Left meanwhile: it is asked again when it is back, never called broken.
					ctx.abortSignal?.throwIfAborted();
					if (frame === undefined) return plain("noVideo");
					copy = keepThumb(as, frame);
				} finally {
					drop?.();
				}
			} else {
				const bytes = await source.bytes(ctx);
				if (bytes === undefined) return plain("notLoaded");
				const thumb = await thumbOf(bytes, fit);
				if (thumb === undefined) return plain("noPicture");
				if (thumb === "tooLarge") return plain("tooLarge");
				copy = keepThumb(as, thumb);
			}
		}
		return { shown: { kind: "picture", size, ...copy.thumb }, drop: copy.drop };
	}
	if (look === "text") {
		const start = await source.bytes(ctx, LIMITS.text);
		if (start === undefined) return plain("notLoaded");
		const lines = linesOf(new Uint8Array(await start.arrayBuffer()), size <= LIMITS.text);
		return lines === undefined ? plain() : { shown: { kind: "text", size, lines } };
	}
	if (extensionOf(name) !== "pdf" || size > LIMITS.pdf) return plain();
	const bytes = await source.bytes(ctx);
	return plain(undefined, bytes === undefined ? undefined : await pagesOf(new Uint8Array(await bytes.arrayBuffer())));
}

/** How many files are read at once: one picture decoded takes up to 256 MB for a moment. */
const AT_ONCE = 2;
let reading = 0;
const waiting: (() => void)[] = [];

/** Runs `work` once fewer than `AT_ONCE` others run; not at all where `ctx` ended meanwhile. */
export async function inTurn<T>(ctx: Context, work: () => Promise<T>): Promise<T> {
	if (reading >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
	else reading++;
	try {
		ctx.abortSignal?.throwIfAborted();
		return await work();
	} finally {
		const next = waiting.shift();
		// The turn passes on as it is, or ends.
		if (next === undefined) reading--;
		else next();
	}
}
