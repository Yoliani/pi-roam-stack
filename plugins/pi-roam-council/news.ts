// Whether a council has a new answer for who reads its row: its newest outcome is after what its page last showed them.

import type { SelectionRow } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "./contract.ts";

/** A row with no read mark has nothing new: whoever never read or asked a council isn't told of it. */
export function isNew({ marks, summary }: Pick<SelectionRow, "marks" | "summary">): boolean {
	// Both are open maps: each value's type is told by `typeof`.
	const read = marks[ReadAt.name];
	const answered = summary?.answeredAt;
	return typeof read === "number" && typeof answered === "number" && read < answered;
}
