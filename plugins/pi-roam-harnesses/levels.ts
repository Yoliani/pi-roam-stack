// How much a harness may do without asking, from the least to the most: one for a chat, which each harness turns into a
// mode of its own (`starts` in `harnesses.ts`). Data only: every facet imports it.

import { oneOf, type Static } from "@earendil-works/pi-roam/v1";

export const LEVELS = ["plan", "ask", "edits", "auto", "bypass"] as const;
/** `own`: whatever the harness's own settings say, as in a terminal. */
export const Level = oneOf(...LEVELS, "own");
export type Level = Static<typeof Level>;

/** What a new chat and a new subagent start with, until an Admin says otherwise. */
export const FIRST_LEVEL: Level = "bypass";

/** How far a level goes. A harness's own settings may allow anything. */
export const rankOf = (level: Level): number => (level === "own" ? LEVELS.length - 1 : LEVELS.indexOf(level));

/** `level`, or `most` where that is less. */
export const atMost = (level: Level, most: Level | undefined): Level =>
	most !== undefined && rankOf(level) > rankOf(most) ? most : level;
