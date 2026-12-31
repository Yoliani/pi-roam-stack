// The row's place inside the message box's frame, above the text. Pi has no slot there, so the plugin puts an element of
// its own before what Pi draws in the frame, and takes it away again with the last file. Nothing of Pi's is moved or
// changed. The frame is found by `data-composer` and `data-composer-field`, two attributes the transcript's public
// contract names; without them the row stands under the box, where Pi draws this plugin's part.

import { type RefObject, useLayoutEffect, useState } from "react";
import styles from "./file-previews.module.css";

/** `place`: none where the frame isn't found. `panel`: the message box itself. */
export type Box = { readonly panel: Element | undefined; readonly place: HTMLElement | undefined };

/** The place for a row while `wanted`; not known until it was looked for from `start`, which is drawn until then. */
export function useBox(start: RefObject<Element | null>, wanted: boolean): Box | undefined {
	const [box, setBox] = useState<Box>();
	const [round, setRound] = useState(0);
	// Made and taken away in one effect, so whatever ends it leaves nothing behind.
	// biome-ignore lint/correctness/useExhaustiveDependencies: each round looks again.
	useLayoutEffect(() => {
		if (!wanted) return;
		const panel = panelAround(start.current);
		const frame = panel?.querySelector("[data-composer-field]");
		const place = frame?.ownerDocument.createElement("div");
		if (place !== undefined) {
			place.className = styles.inside!;
			place.setAttribute("data-file-previews-inside", "");
			frame?.prepend(place);
		}
		setBox({ panel, place });
		// Pi may draw its frame anew: then the place is looked for again.
		const observer = new MutationObserver(() => {
			if (place?.isConnected !== false) return;
			observer.disconnect();
			setBox(undefined);
			setRound((was) => was + 1);
		});
		if (panel?.parentElement) observer.observe(panel.parentElement, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			place?.remove();
			setBox(undefined);
		};
	}, [start, wanted, round]);
	return wanted ? box : undefined;
}

function panelAround(start: Element | null): Element | undefined {
	for (let around = start?.parentElement ?? null; around !== null; around = around.parentElement) {
		const panel = around.querySelector("[data-composer]");
		if (panel !== null) return panel;
	}
	return undefined;
}
