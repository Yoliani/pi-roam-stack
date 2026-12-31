// The room this plugin's part takes in the row under the message box, told to that row, so that in a narrow one the model's
// name leaves it free (harness-footer.module.css). Pi breaks the row by the name's whole width, before it is cut short: without this a long
// name takes a line of its own, and the figures another.

import { type RefObject, useLayoutEffect } from "react";

/** Keeps the width of `part` in the property `name` of the row it stands in, for as long as it shows. */
export function useFooterRoom(
	part: RefObject<HTMLElement | null>,
	name: `--footer-room-${string}`,
	shown = true,
): void {
	useLayoutEffect(() => {
		const element = part.current;
		const row = element?.closest<HTMLElement>("[data-composer-footer]");
		if (!shown || element === null || row === null || row === undefined) return;
		const tell = () => row.style.setProperty(name, `${element.getBoundingClientRect().width}px`);
		// Before the first paint, so nothing moves.
		tell();
		const watching = new ResizeObserver(tell);
		watching.observe(element);
		return () => {
			watching.disconnect();
			row.style.removeProperty(name);
		};
	}, [part, name, shown]);
}
