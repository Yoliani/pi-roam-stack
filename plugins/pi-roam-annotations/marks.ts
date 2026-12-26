// The commented text marked in the chat, with the browser's own highlights: the page's elements stay as Pi drew them.
// Every chat on the page shares the two highlights; each adds its ranges and takes back only those.

import { useEffect, useRef } from "react";
import type { Passage } from "./contract.ts";
import { rangeOf, rowSelector, transcriptSelector, viewAround } from "./passages.ts";

/** Styled in `annotations.module.css`: the comments to send, and the one just gone to. */
const COMMENTED = "edgardo-annotations";
const GONE_TO = "edgardo-annotations-now";

type Marked = { readonly passage: Passage; readonly now: boolean };

/** Marks `passages` in the transcript of `conversation` around `place`, and again whenever their messages are drawn anew. */
export function useMarks(
	place: Element | null,
	conversation: string,
	passages: readonly Passage[],
	now: readonly Passage[],
): void {
	const observed = useRef<Element | undefined>(undefined);
	useEffect(() => {
		// A browser without highlights shows the comments in the list alone.
		if (place === null || passages.length + now.length === 0 || !("highlights" in CSS)) return;
		// The view stays while its transcript comes and goes.
		const view = viewAround(place, conversation) ?? observed.current;
		if (view === undefined) return;
		observed.current = view;
		const marked: Marked[] = [
			...passages.map((passage) => ({ passage, now: false })),
			...now.map((passage) => ({ passage, now: true })),
		];
		const rows = marked.map(({ passage }) => rowSelector(passage.entry)).join(",");
		let taken: (() => void) | undefined;
		const mark = () => {
			taken?.();
			const transcript = view.querySelector(transcriptSelector(conversation));
			const ranges = marked.flatMap(({ passage, now }) => {
				const row = transcript?.querySelector(rowSelector(passage.entry));
				const range = row ? rangeOf(row, passage) : undefined;
				return range === undefined ? [] : [{ name: now ? GONE_TO : COMMENTED, range }];
			});
			for (const { name, range } of ranges) {
				const highlight = CSS.highlights.get(name) ?? new Highlight();
				if (name === GONE_TO) highlight.priority = 1;
				CSS.highlights.set(name, highlight.add(range));
			}
			taken = () => {
				for (const { name, range } of ranges) CSS.highlights.get(name)?.delete(range);
			};
		};
		mark();
		let frame: number | undefined;
		const observer = new MutationObserver((records) => {
			// An answer being written changes the page at every frame; only the marked messages count, and rows coming.
			const counts = records.some(({ target }) => {
				const element = target instanceof Element ? target : target.parentElement;
				const row = element?.closest("[data-row-key]");
				return row === null || row === undefined ? true : row.matches(rows);
			});
			if (counts)
				frame ??= requestAnimationFrame(() => {
					frame = undefined;
					mark();
				});
		});
		observer.observe(view, { childList: true, characterData: true, subtree: true });
		return () => {
			observer.disconnect();
			if (frame !== undefined) cancelAnimationFrame(frame);
			taken?.();
		};
	}, [place, conversation, passages, now]);
}
