// The captains' faces: twelve drawn here, animals in a captain's cap; the still avatars of the Winkfold library; and
// people's own pictures. All are addresses of inline images, so an `img` and a stylesheet take any.

import { WINKFOLD_ART } from "./winkfold-art.ts";

const INK = "#1d2433";

/** Six animals: what stands behind the head, and what is on it. */
const ANIMALS = {
	bear: (c: string, d: string) => [ears(c, d), `<ellipse cx="32" cy="47" rx="9" ry="7" fill="${d}"/>${nose(44)}`],
	cat: (c: string, d: string) => [
		`<path d="M13 34 15 14 30 24ZM51 34 49 14 34 24Z" fill="${c}"/>`,
		`${nose(44)}<path d="M8 43l10 2M8 49l10-1M56 43l-10 2M56 49l-10-1" stroke="${d}" stroke-width="1.6" stroke-linecap="round"/>`,
	],
	rabbit: (c: string, d: string) => [
		`<g fill="${c}"><ellipse cx="13" cy="25" rx="6" ry="17" transform="rotate(-24 13 25)"/><ellipse cx="51" cy="25" rx="6" ry="17" transform="rotate(24 51 25)"/></g>`,
		`${nose(44)}<path d="M29 50h6v5h-6z" fill="#fff"/><path d="M32 50v5" stroke="${d}"/>`,
	],
	frog: (c: string, d: string) => [
		`<circle cx="15" cy="30" r="8" fill="${c}"/><circle cx="49" cy="30" r="8" fill="${c}"/>`,
		`<path d="M21 48q11 8 22 0" fill="none" stroke="${d}" stroke-width="2.6" stroke-linecap="round"/>`,
	],
	fox: (c: string, d: string) => [
		`<path d="M11 36 11 13 29 25ZM53 36 53 13 35 25Z" fill="${c}"/>`,
		`<path d="M13 43q10-1 19 12 9-13 19-12-4 15-19 15T13 43" fill="${d}"/>${nose(47)}`,
	],
	penguin: (_c: string, d: string) => [
		"",
		`<path d="M32 36c-4-6-15-4-14 7 1 9 8 14 14 14s13-5 14-14c1-11-10-13-14-7" fill="${d}"/><path d="M26 45h12l-6 8z" fill="#f2a33a"/>`,
	],
} as const;

const ears = (c: string, d: string) =>
	`<circle cx="14" cy="26" r="8" fill="${c}"/><circle cx="50" cy="26" r="8" fill="${c}"/><circle cx="14" cy="26" r="4" fill="${d}"/><circle cx="50" cy="26" r="4" fill="${d}"/>`;
const nose = (y: number) => `<ellipse cx="32" cy="${y}" rx="3.4" ry="2.4" fill="${INK}"/>`;

const EYES = `<circle cx="24" cy="39" r="2.6" fill="${INK}"/><circle cx="40" cy="39" r="2.6" fill="${INK}"/>`;
const GLASSES = `<path d="M15 35h15v5a5 5 0 0 1-5 5h-4a6 6 0 0 1-6-6zM34 35h15v4a6 6 0 0 1-6 6h-4a5 5 0 0 1-5-5zM29 36h6" fill="${INK}" stroke="${INK}" stroke-width="1.5"/>`;
const PATCH = `<path d="M13 31l38 7" stroke="${INK}" stroke-width="2"/><path d="M34 35l13 2q-1 9-7 8t-6-10" fill="${INK}"/><circle cx="24" cy="39" r="2.6" fill="${INK}"/>`;

const cap = (band: string) =>
	`<path d="M12 23C10 10 22 6 32 6s22 4 20 17z" fill="#fff"/><path d="M13 22h38v7q-19-5-38 0z" fill="${band}"/><path d="M15 29q17-7 34 0-17 5-34 0" fill="${INK}"/><circle cx="32" cy="20" r="4" fill="#f2b838"/>`;

/** Each face: its animal, tile, coat, second coat, cap's band and eyes. */
const FACES = [
	["bear", "#3f9b6c", "#9a5a3c", "#d9a47e", "#24427a", EYES],
	["cat", "#3569c9", "#f0a24b", "#8a4d15", "#7a2433", EYES],
	["fox", "#7b55c7", "#e2703a", "#fff3e6", "#24427a", EYES],
	["penguin", "#e3a22b", "#2f3a52", "#ffffff", "#24427a", EYES],
	["frog", "#d9574a", "#63b05a", "#25572a", "#24427a", EYES],
	["rabbit", "#2b9aa0", "#ece6df", "#9b8f86", "#a8324a", EYES],
	["cat", "#d5669a", "#555c6e", "#c9cedb", "#24427a", GLASSES],
	["bear", "#5b7fae", "#f1ede6", "#cfc4b4", "#1f5f58", PATCH],
	["frog", "#e8b93c", "#3f8f86", "#143f3a", "#7a2433", GLASSES],
	["fox", "#4e8c4a", "#8e99ab", "#f3f5f8", "#7a2433", PATCH],
	["rabbit", "#8a5a3f", "#c89a74", "#6e4a30", "#24427a", GLASSES],
	["penguin", "#c94f7c", "#3b2f5c", "#ffffff", "#1f5f58", EYES],
] as const;

const DRAWN = FACES.map(([animal, tile, coat, second, band, eyes]) => {
	const [behind, front] = ANIMALS[animal](coat, second);
	// A penguin's face is over its eyes' place, a frog's eyes are not: the eyes go last, under the cap.
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M0 0h64v64H0z" fill="${tile}"/>${behind}<ellipse cx="32" cy="41" rx="21" ry="19" fill="${coat}"/>${front}${eyes}${cap(band)}</svg>`;
	return imageOf(svg);
});

/** The drawn faces as a captain stores them. */
export const DRAWN_FACES: readonly string[] = DRAWN.map((_url, index) => `drawn:${index}`);

/** A pack of the Winkfold library. */
export type Pack = keyof typeof WINKFOLD_ART;

/** The packs, in the order they are offered. */
// Cast: its keys are the packs.
export const PACKS = Object.keys(WINKFOLD_ART) as readonly Pack[];

/** An avatar of the library: as a captain stores it, its pack, its name and its image. */
export type Avatar = { readonly face: string; readonly pack: Pack; readonly name: string; readonly svg: string };

const LIBRARY: ReadonlyMap<string, Avatar> = new Map(
	PACKS.flatMap((pack) =>
		WINKFOLD_ART[pack].map(([slug, name, svg]) => {
			const face = `winkfold:${pack}/${slug}`;
			return [face, { face, pack, name, svg }] as const;
		}),
	),
);

/** The avatar stored face `face` is; `undefined` for any other face, and for one this version's library doesn't have. */
export const avatarOf = (face: string): Avatar | undefined => LIBRARY.get(face);

/** The avatars of pack `pack`. */
export const avatarsIn = (pack: Pack): readonly Avatar[] => [...LIBRARY.values()].filter((each) => each.pack === pack);

/** A drawn face at random, for a new captain's form. */
export const anyFace = (): string => DRAWN_FACES[Math.floor(Math.random() * DRAWN_FACES.length)]!;

/** The face captain `id` shows for stored face `face`: itself; for none or an unknown one, the drawn one its id picks. */
export function shownFace(face: string, id: string): string {
	if (face.startsWith("data:image/") || LIBRARY.has(face)) return face;
	const index = face.startsWith("drawn:") ? Number(face.slice("drawn:".length)) : sumOf(id);
	return DRAWN_FACES[index % DRAWN_FACES.length]!;
}

/** The image of stored face `face` for captain `id` (see `shownFace`). */
export function faceUrl(face: string, id: string): string {
	const shown = shownFace(face, id);
	const avatar = LIBRARY.get(shown);
	if (avatar !== undefined) return imageOf(avatar.svg);
	return shown.startsWith("drawn:") ? DRAWN[Number(shown.slice("drawn:".length))]! : shown;
}

function imageOf(svg: string): string {
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const sumOf = (id: string) => [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);

/** The face in a captain's row summary. */
export function storedFace(summary: Readonly<Record<string, unknown>> | null): string {
	return typeof summary?.face === "string" ? summary.face : "";
}

/** A picture's side as kept, in pixels: a large face on a dense screen. */
const SIDE = 128;

/** Picture `file` cut to its middle square and made small; rejects for a file the browser can't read as a picture. */
export async function pictureOf(file: Blob): Promise<string> {
	const picture = await createImageBitmap(file);
	const side = Math.min(picture.width, picture.height);
	const canvas = document.createElement("canvas");
	canvas.width = SIDE;
	canvas.height = SIDE;
	const draw = canvas.getContext("2d")!;
	draw.imageSmoothingQuality = "high";
	draw.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
	picture.close();
	// A browser that writes no WebP answers a PNG: at most 90 KB for a photo, so JPEG then.
	const webp = canvas.toDataURL("image/webp", 0.85);
	return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
}
