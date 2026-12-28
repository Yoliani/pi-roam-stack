// What the person shows inside what, to change from anywhere on the page: a menu's item has no place of its own in it, and
// a form is gone by the time what it made is known. One hold for the page's life writes for them all.

import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect } from "react";
import { showIn } from "./nesting.ts";
import { Inside } from "./preferences.ts";

type Show = (projects: readonly string[], parents: readonly string[]) => Promise<string | undefined>;
let show: Show = async () => undefined;

/** Shows `projects`, those of one row, inside the row of `parents`; none: where they are. Answers why it can't. */
export const showInside: Show = (projects, parents) => show(projects, parents);

/** Draws nothing. */
export function InsideHold() {
	const [value, set] = usePreference(Inside);
	const { overlap } = useAction();
	useLayoutEffect(() => {
		show = async (projects, parents) => {
			const reply = await overlap((ctx) => set(showIn(value, projects, parents), ctx));
			return reply.kind === "failed" ? reply.error : undefined;
		};
	}, [value, set, overlap]);
	return null;
}
