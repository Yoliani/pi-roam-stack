// Which files are drawn: those near the screen. The rest stand there as plain text, which finds and copies as the
// drawn lines do but costs the page next to nothing.

import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

/** The part of the tab that scrolls carries this attribute; without one, the page scrolls. */
const SCROLLS = "[data-pull-body]";

/**
 * Whether `ref`'s element is to be drawn: it is within a screen's height of the screen. While an end of the page's
 * selection is in it, it stays as it is: drawn otherwise, the browser would drop the selection.
 */
export function useDrawn(ref: RefObject<HTMLElement | null>): boolean {
	const [near, setNear] = useState(false);
	const [drawn, setDrawn] = useState(false);
	// Before the page paints, so what is on screen never shows plain first.
	useLayoutEffect(() => {
		const element = ref.current;
		if (element === null) return;
		const root = element.closest(SCROLLS);
		const screen = root?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, height: innerHeight };
		const { top, bottom } = element.getBoundingClientRect();
		if (top < screen.bottom + screen.height && bottom > screen.top - screen.height) {
			setNear(true);
			setDrawn(true);
		}
		const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)?.isIntersecting === true), {
			root,
			rootMargin: "100% 0px",
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);
	useEffect(() => {
		if (near === drawn) return;
		const settle = () => {
			if (!holdsSelection(ref.current)) setDrawn(near);
		};
		settle();
		document.addEventListener("selectionchange", settle);
		return () => document.removeEventListener("selectionchange", settle);
	}, [ref, near, drawn]);
	return drawn;
}

function holdsSelection(element: HTMLElement | null): boolean {
	const selection = document.getSelection();
	if (element === null || selection === null || selection.isCollapsed) return false;
	return element.contains(selection.anchorNode) || element.contains(selection.focusNode);
}
