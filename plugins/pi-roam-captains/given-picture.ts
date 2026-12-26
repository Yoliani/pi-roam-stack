// Pictures a person gives by pasting or dropping while a face picker is open: found here, then read as an uploaded file
// is (`FacePicker`'s own `upload`).
//
// A paste counts wherever the focus is in the picker's dialog or form, or when nothing has it; never one elsewhere, such
// as in the chat box. Text stays the text field's. A drop counts on the picker alone; beside it a file is refused, as
// the browser would else leave the page and open it. All of it is heard only while the picker is there.

import { type RefObject, useEffect, useEffectEvent, useState } from "react";

/** A picture's drag: over the picker, or elsewhere on the page (`near`). */
export type Dragged = "over" | "near" | undefined;

type Given = {
	/** The picker. */
	readonly zone: RefObject<HTMLElement | null>;
	/** Nothing is taken then; the page still doesn't leave for a file dropped. */
	readonly disabled: boolean;
	/** The first picture of what was given, else its first file. */
	readonly onFile: (file: File) => void;
	/** A drop from a web page that brought only an address. */
	readonly onAddress: () => void;
};

/** Hears pastes and drops for the picker at `zone`, for as long as it is shown; answers what is dragged now. */
export function useGivenPicture({ zone, disabled, onFile, onAddress }: Given): Dragged {
	const [dragged, setDragged] = useState<Dragged>();
	const pasted = useEffectEvent((event: ClipboardEvent) => {
		const { clipboardData: data, target } = event;
		if (disabled || data === null || zone.current === null || !hears(zone.current, target)) return;
		const files = [...data.files];
		const file = pictureIn(files);
		if (file === undefined) return;
		// An office program copies text with a picture of it: in a text field the text is meant. A file copied from a
		// folder brings its name as text, but nothing formatted.
		const isText = data.types.includes("text/html") && data.getData("text/plain").trim() !== "";
		if (isTextField(target) && (isText || !isPicture(file))) return;
		event.preventDefault();
		event.stopPropagation();
		onFile(file);
	});
	const draggedOver = useEffectEvent((event: DragEvent) => {
		const at = placeOf(event, zone.current);
		if (at === undefined) return setDragged(undefined);
		event.preventDefault();
		if (event.dataTransfer !== null) event.dataTransfer.dropEffect = at === "over" && !disabled ? "copy" : "none";
		setDragged(disabled ? undefined : at);
	});
	const dropped = useEffectEvent((event: DragEvent) => {
		setDragged(undefined);
		const at = placeOf(event, zone.current);
		if (at === undefined) return;
		event.preventDefault();
		if (at !== "over" || disabled) return;
		const file = pictureIn([...(event.dataTransfer?.files ?? [])]);
		if (file === undefined) onAddress();
		else onFile(file);
	});
	useEffect(() => {
		const heard = new AbortController();
		const { signal } = heard;
		// Before a text field takes it.
		document.addEventListener("paste", (event) => pasted(event), { signal, capture: true });
		// After whatever else on the page takes drops.
		window.addEventListener("dragenter", (event) => draggedOver(event), { signal });
		window.addEventListener("dragover", (event) => draggedOver(event), { signal });
		window.addEventListener("drop", (event) => dropped(event), { signal });
		// Out of the page, or given up: into another element of it, `relatedTarget` names that.
		window.addEventListener("dragleave", (event) => event.relatedTarget === null && setDragged(undefined), {
			signal,
		});
		return () => heard.abort();
	}, []);
	return dragged;
}

const isPicture = ({ type }: File) => type.startsWith("image/");

/** The first picture among `files`, else the first file: read as one, it says what is wrong. */
const pictureIn = (files: readonly File[]): File | undefined => files.find(isPicture) ?? files[0];

/** Whether a paste at `target` is for the picker `zone`: in its dialog, or its form where that is in none, or nowhere. */
function hears(zone: HTMLElement, target: EventTarget | null): boolean {
	// Another dialog is open over it.
	if (zone.closest('[inert], [aria-hidden="true"]') !== null) return false;
	if (target === document.body || target === document.documentElement || target === document) return true;
	const around = zone.closest('[role="dialog"]') ?? zone.closest("[data-captain-make]") ?? zone;
	return target instanceof Node && around.contains(target);
}

const isTextField = (target: EventTarget | null): boolean =>
	target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea"));

/** Where drag `event` is, if it is of files or of an address and nobody else takes it. */
function placeOf(event: DragEvent, zone: HTMLElement | null): Dragged {
	const { target } = event;
	const types = event.dataTransfer?.types ?? [];
	const hasFiles = types.includes("Files");
	if (event.defaultPrevented || !(hasFiles || types.includes("text/uri-list"))) return undefined;
	if (target instanceof Node && zone?.contains(target)) return "over";
	// An address is text for a text field.
	return !hasFiles && isTextField(target) ? undefined : "near";
}
