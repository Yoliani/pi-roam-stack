// Marking a council read from what its page shows: the reader's `ReadAt` raised while the page is visible. The mark only
// rises, so a lower value (another device read further) is refused, which is done and no failure; a write the page's link
// took down with it is made again once the connection is back.

import { type EpochMs, isChordError, MyMarks, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messageOf, PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { ReadAt } from "./contract.ts";

/** The marks' hold reads nothing: their `set` is all a mark calls. */
const NO_READ = [] as const;

/** `read` raises the reader's mark on `council` to `at`; `error`: why it couldn't. */
export function useReadMark(workspace: WorkspaceId, council: ThingId) {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	const { overlap, error: refused } = useAction(marks);
	const [wanted, setWanted] = useState<{ readonly council: ThingId; readonly at: EpochMs }>();
	const read = useCallback(
		(at: EpochMs) =>
			setWanted((before) => (before?.council === council && before.at >= at ? before : { council, at })),
		[council],
	);
	const isVisible = useVisible();
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	useEffect(() => {
		if (!isVisible || !connected || marks === undefined || wanted?.council !== council) return;
		void overlap(async (ctx) => {
			try {
				await marks.plain.set({ workspace, row: council, mark: ReadAt.name, value: wanted.at }, ctx);
			} catch (failure: unknown) {
				if (isChordError(failure, "unavailable")) return;
				if (!(isChordError(failure, "invalid") && messageOf(failure)?.key === "markBelow")) throw failure;
			}
		});
	}, [isVisible, connected, marks, wanted, workspace, council, overlap]);
	return { read, error: hold.kind === "failed" ? hold.error : refused };
}

/** Whether the page is in sight: nobody reads an answer in a tab behind. */
function useVisible() {
	const [isVisible, setVisible] = useState(() => document.visibilityState !== "hidden");
	useEffect(() => {
		const see = () => setVisible(document.visibilityState !== "hidden");
		document.addEventListener("visibilitychange", see);
		see();
		return () => document.removeEventListener("visibilitychange", see);
	}, []);
	return isVisible;
}
