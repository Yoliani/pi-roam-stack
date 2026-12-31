// The files a person gives a message box, as this browser has them: shown at once, before and while they are uploaded,
// and never fetched back. Pi gives a plugin only a file's chip, with the file's name. The file itself comes with the
// page's own events (a paste, a drop, a file picked), and its chip right after. Once uploaded, Pi puts the file's
// mention in the place of its chip, in one change.

import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { ownSource, type Source } from "./read.ts";
import type { FileMention } from "./subject.ts";

/** A file's chip in the draft: of a file on its machine, or (`file` none) of one still in this browser. */
export type Attached = { readonly chip: string; readonly label: string; readonly file: FileMention | undefined };

/** A file of this browser; `key` stays from its chip to its mention, so its card does. */
export type Own = { readonly key: string; readonly file: File; readonly source: Source };

/** What a box's chips show from this browser: each chip's file, and the chips there were. */
export type Links = { readonly attached: readonly Attached[]; readonly owns: ReadonlyMap<string, Own> };
export const NO_LINKS: Links = { attached: [], owns: new Map() };

/** The most files remembered that are in no chip now: a send that fails gives its chips back. */
const REMEMBERED = 24;

let keys = 0;

/** The links once the box holds `attached`; `given`: the files the last event brought. */
export function linked(
	{ attached: before, owns }: Links,
	attached: readonly Attached[],
	given: readonly File[],
): Links {
	const next = new Map(owns);
	const now = new Set(attached.map(({ chip }) => chip));
	const taken = new Set([...owns.values()].map(({ file }) => file));
	// The chips that went in this change: a mention that came with it is what one of them became.
	const gone = before.filter(({ chip, file }) => file === undefined && !now.has(chip) && owns.has(chip));
	for (const { chip, label, file } of attached) {
		if (next.has(chip)) continue;
		if (file === undefined) {
			const own = given.find((each) => each.name === label && !taken.has(each));
			if (own === undefined) continue;
			taken.add(own);
			next.set(chip, { key: `own ${++keys}`, file: own, source: ownSource(own) });
			continue;
		}
		const at = gone.findIndex((each) => each.label === label);
		if (at < 0) continue;
		const [was] = gone.splice(at, 1);
		next.set(chip, owns.get(was!.chip)!);
		next.delete(was!.chip);
	}
	const left = [...next.keys()].filter((chip) => !now.has(chip));
	for (const chip of left.slice(0, -REMEMBERED)) next.delete(chip);
	return { attached, owns: next };
}

/** Each box's links, for the page's life: another session may be looked at while files upload. */
const kept = new Map<string, Links>();

/** The files of this browser behind `attached`, by chip, in the message box `box`. */
export function useOwn(box: string, attached: readonly Attached[]): ReadonlyMap<string, Own> {
	const given = useRef<readonly File[]>([]);
	useEffect(() => {
		const take = (files: FileList | null | undefined) => {
			if (files?.length) given.current = [...files];
		};
		const picked = ({ target }: Event) => {
			if (target instanceof HTMLInputElement && target.type === "file") take(target.files);
		};
		const dropped = ({ dataTransfer }: DragEvent) => take(dataTransfer?.files);
		const pasted = ({ clipboardData }: ClipboardEvent) => take(clipboardData?.files);
		// Before Pi takes them: a file field is emptied once it has.
		document.addEventListener("change", picked, true);
		document.addEventListener("drop", dropped, true);
		document.addEventListener("paste", pasted, true);
		return () => {
			document.removeEventListener("change", picked, true);
			document.removeEventListener("drop", dropped, true);
			document.removeEventListener("paste", pasted, true);
		};
	}, []);
	const [links, setLinks] = useState(() => kept.get(box) ?? NO_LINKS);
	// While drawing, so a card is never drawn without its file first.
	let now = links;
	if (links.attached !== attached) {
		now = linked(links, attached, given.current);
		setLinks(now);
	}
	useEffect(() => {
		if (links.owns.size === 0) kept.delete(box);
		else kept.set(box, links);
	}, [box, links]);
	return now.owns;
}

/** How a file of this browser goes, as its chip says it. */
export type Upload =
	| { readonly kind: "held" }
	| { readonly kind: "sending"; readonly percent: number }
	| { readonly kind: "failed"; readonly why: string | undefined };

/**
 * How the uploads of `chips` go, by chip. Pi keeps it to itself, so it is read off what Pi shows: the chip's state and
 * bar, and for a failure the notice above the text. Without those marks a card shows the file alone, and the chip says
 * the rest as ever.
 */
export function useUploads(row: RefObject<Element | null>, chips: readonly string[]): ReadonlyMap<string, Upload> {
	const [uploads, setUploads] = useState<ReadonlyMap<string, Upload>>(NONE);
	const asked = chips.join(" ");
	const ids = useMemo(() => (asked === "" ? [] : asked.split(" ")), [asked]);
	useEffect(() => {
		if (ids.length === 0) return setUploads(NONE);
		let box: Element | null = null;
		for (
			let around = row.current?.parentElement ?? null;
			around !== null && box === null;
			around = around.parentElement
		)
			box = around.querySelector("[data-composer]");
		if (box === null) return;
		const panel = box;
		const look = () =>
			setUploads((was) => {
				const now = new Map<string, Upload>();
				for (const id of ids) {
					const upload = uploadIn(panel, id, was.get(id));
					if (upload !== undefined) now.set(id, upload);
				}
				return same(was, now) ? was : now;
			});
		const observer = new MutationObserver(look);
		observer.observe(panel, {
			attributes: true,
			attributeFilter: ["data-upload", "aria-valuenow"],
			childList: true,
			subtree: true,
		});
		look();
		return () => observer.disconnect();
	}, [row, ids]);
	return uploads;
}

const NONE: ReadonlyMap<string, Upload> = new Map();

const same = (a: ReadonlyMap<string, Upload>, b: ReadonlyMap<string, Upload>) =>
	a.size === b.size && [...b].every(([id, upload]) => JSON.stringify(upload) === JSON.stringify(a.get(id)));

function uploadIn(panel: Element, id: string, was: Upload | undefined): Upload | undefined {
	const chip = panel.querySelector(`[data-chip-id="${CSS.escape(id)}"]`)?.querySelector<HTMLElement>("[data-upload]");
	switch (chip?.dataset.upload) {
		case "pending":
			return { kind: "held" };
		case "uploading":
			return {
				kind: "sending",
				percent: Number(chip.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow") ?? 0),
			};
		case "failed": {
			// The notice may be closed: what it said is kept.
			const why = whyFailed(panel, chip.textContent ?? "");
			return { kind: "failed", why: why ?? (was?.kind === "failed" ? was.why : undefined) };
		}
		default:
			return undefined;
	}
}

/**
 * What Pi's notice says of the file whose chip says `chip`. Of several files it has a sentence each, one after the
 * other, so where more than one failed it is left to the notice.
 */
function whyFailed(panel: Element, chip: string): string | undefined {
	const notice = panel.querySelector("[data-upload-failed]")?.cloneNode(true) as Element | undefined;
	if (notice === undefined || panel.querySelectorAll('[data-upload="failed"]').length > 1) return undefined;
	for (const button of notice.querySelectorAll("button, svg")) button.remove();
	const words = notice.textContent?.trim() ?? "";
	return words === "" || chip === "" ? undefined : words;
}
