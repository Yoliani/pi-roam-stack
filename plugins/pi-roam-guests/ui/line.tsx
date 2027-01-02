// Pi's line of information under the message box (model, where it works, context, cost), and a place in it for the
// guests' pictures: right before the figures. Pi has no slot for a part there. Its `footer` slot puts one before the
// model, and on a phone its third part goes into a More menu. So the part stands in the `below` slot, which has no such
// limit, and moves what it draws into the line. Without the two marks of Pi's this looks for, it stays under the line.

import { type ReactNode, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./guests.module.css";

export function InTheLine({ children }: { readonly children: ReactNode }) {
	const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
	const [host] = useState(() => {
		const element = document.createElement("span");
		element.className = styles.inLine ?? "";
		element.dataset.guestsLine = "";
		return element;
	});
	useLayoutEffect(() => {
		// The box and the row this stands in are side by side.
		const composer = anchor?.closest("[data-composer-below]")?.parentElement;
		if (anchor == null || composer == null) return;
		const place = () => {
			const figures = composer.querySelector("[data-composer-footer] [data-composer-figures]");
			if (figures !== null) {
				if (figures.previousSibling !== host) figures.before(host);
			} else if (anchor.nextSibling !== host) anchor.after(host);
		};
		place();
		// The line, and its figures, may come or be drawn anew after this.
		const observer = new MutationObserver(place);
		observer.observe(composer, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			host.remove();
		};
	}, [anchor, host]);
	return (
		<>
			<span data-guests-anchor="" hidden ref={setAnchor} />
			{createPortal(children, host)}
		</>
	);
}
