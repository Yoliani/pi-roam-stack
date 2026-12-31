// Small copies of pictures. A photo of 12 megapixels takes 48 MB once it is decoded, so it is decoded once, drawn small,
// and let go. The small copy is a compressed blob of some 50 KB, which the browser decodes only while an `img` shows it.
// The last ones not shown are kept, so scrolling back reads nothing again.

import { LIMITS } from "./kinds.ts";

export type Thumb = {
	readonly url: string;
	readonly width: number;
	readonly height: number;
	/** A video's length; none where it doesn't say. */
	readonly seconds?: number;
};

/** Where a copy is drawn: the most pixels it takes, for a screen of two pixels a point. */
export const FITS = {
	/** In the message box. */
	small: { width: 352, height: 192 },
	/** One of several in a message. */
	tile: { width: 640, height: 400 },
	/** Alone in a message. */
	large: { width: 1024, height: 640 },
} as const;
export type Fit = keyof typeof FITS;

/** A picture longer than this many times its width shows its upper part: whole, it would be a line. */
const LONGEST = 2;
/** How many copies that nothing shows are kept. */
const KEPT = 40;

type Kept = { readonly thumb: Thumb; users: number };
const kept = new Map<string, Kept>();

/** The copy kept as `key`, in use until `drop`; none: not kept. */
export function keptThumb(key: string): { readonly thumb: Thumb; readonly drop: () => void } | undefined {
	const found = kept.get(key);
	if (found === undefined) return undefined;
	// The last used goes last.
	kept.delete(key);
	kept.set(key, found);
	found.users++;
	let dropped = false;
	return {
		thumb: found.thumb,
		drop: () => {
			if (dropped) return;
			dropped = true;
			found.users--;
			sweep();
		},
	};
}

/** Keeps `thumb` as `key`, in use until `drop`. */
export function keepThumb(key: string, thumb: Thumb) {
	const before = keptThumb(key);
	if (before !== undefined) {
		URL.revokeObjectURL(thumb.url);
		return before;
	}
	kept.set(key, { thumb, users: 0 });
	return keptThumb(key)!;
}

function sweep(): void {
	let over = [...kept.values()].filter(({ users }) => users === 0).length - KEPT;
	for (const [key, { thumb, users }] of kept) {
		if (over <= 0) return;
		if (users > 0) continue;
		URL.revokeObjectURL(thumb.url);
		kept.delete(key);
		over--;
	}
}

/** What is drawn of a picture of `width` by `height`, and how large, to fit `fit`; never larger than it is. */
export function drawn(width: number, height: number, fit: Fit) {
	const shown = Math.min(height, width * LONGEST);
	const scale = Math.min(1, FITS[fit].width / width, FITS[fit].height / shown);
	return { shown, width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(shown * scale)) };
}

/** `picture` drawn small; none where the browser can't decode it. `tooLarge`: more pixels than are decoded here. */
export async function thumbOf(picture: Blob, fit: Fit): Promise<Thumb | "tooLarge" | undefined> {
	const url = URL.createObjectURL(picture);
	const image = new Image();
	try {
		// Its size is known from its first bytes; it is decoded only once it is drawn.
		const loaded = await new Promise<boolean>((done) => {
			image.onload = () => done(true);
			image.onerror = () => done(false);
			image.src = url;
		});
		if (!loaded) return undefined;
		// A drawing in SVG may name no size.
		const width = image.naturalWidth || 300;
		const height = image.naturalHeight || 150;
		if (width * height > LIMITS.pixels) return "tooLarge";
		const to = drawn(width, height, fit);
		const canvas = document.createElement("canvas");
		canvas.width = to.width;
		canvas.height = to.height;
		const context = canvas.getContext("2d");
		if (context === null) return undefined;
		context.imageSmoothingQuality = "high";
		if (picture.type.startsWith("image/svg"))
			context.drawImage(image, 0, 0, width, to.shown, 0, 0, to.width, to.height);
		else {
			// Not drawn from the `img`: the browser keeps an image's pixels for a while, at 48 MB a photo. A bitmap's go
			// with `close`.
			const small = await createImageBitmap(picture, 0, 0, width, to.shown, {
				resizeWidth: to.width,
				resizeHeight: to.height,
				resizeQuality: "high",
			});
			context.drawImage(small, 0, 0);
			small.close();
		}
		return await packed(canvas);
	} catch {
		// Its first bytes are a picture's, the rest are not.
		return undefined;
	} finally {
		image.removeAttribute("src");
		URL.revokeObjectURL(url);
	}
}

/** What `canvas` shows, compressed; its pixels go now, not at the next collection. */
export async function packed(canvas: HTMLCanvasElement): Promise<Thumb | undefined> {
	const { width, height } = canvas;
	const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", 0.85));
	canvas.width = 0;
	return small === null ? undefined : { url: URL.createObjectURL(small), width, height };
}
