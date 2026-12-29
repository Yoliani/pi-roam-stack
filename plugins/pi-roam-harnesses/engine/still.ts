// Answers that count only once they stood still: a chat moves for a moment after it opens (it scrolls to its end, and rows
// below the message box come one by one), and a press aimed at one answer may land on another. Part of what moves is Pi's own,
// so it can't be kept from moving here.

import { type MouseEvent, type RefObject, useEffect, useMemo, useRef } from "react";

/** How long nothing may have moved before a press counts: about what a person takes from seeing to pressing. */
const STILL_MS = 400;

/**
 * For the element around the answers: `row` goes on it as `ref`, the rest as its handlers. It has `data-harness-moves` while
 * presses don't count. The keyboard aims at an answer itself, so it always counts.
 */
export function useStill(row: RefObject<HTMLDivElement | null>) {
	const isStill = useRef(false);
	useEffect(() => {
		const element = row.current;
		if (element === null) return;
		let frame = 0;
		let was = "";
		let since = 0;
		const look = () => {
			const now = [...element.children]
				.map((one) => one.getBoundingClientRect())
				.map(({ left, top }) => `${Math.round(left)},${Math.round(top)}`)
				.join(" ");
			if (now !== was) {
				was = now;
				since = performance.now();
			}
			isStill.current = performance.now() - since >= STILL_MS;
			element.toggleAttribute("data-harness-moves", !isStill.current);
		};
		// Looks at each frame only until it stands still; what could move it again begins that anew.
		const follow = () => {
			look();
			cancelAnimationFrame(frame);
			if (!isStill.current) frame = requestAnimationFrame(follow);
		};
		const sizes = new ResizeObserver(follow);
		for (let one: Element | null = element; one !== null; one = one.parentElement) sizes.observe(one);
		document.addEventListener("scroll", follow, { capture: true, passive: true });
		follow();
		return () => {
			cancelAnimationFrame(frame);
			sizes.disconnect();
			document.removeEventListener("scroll", follow, { capture: true });
		};
	}, [row]);
	return useMemo(() => {
		let isAimed = false;
		return {
			onPointerDownCapture: () => {
				isAimed = isStill.current;
			},
			onClickCapture: (event: MouseEvent) => {
				if (event.detail === 0 || (isAimed && isStill.current)) return;
				event.preventDefault();
				event.stopPropagation();
			},
		};
	}, []);
}
