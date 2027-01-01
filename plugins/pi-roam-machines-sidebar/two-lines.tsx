// A project's row of two lines: the app's own row, its picture grown to both lines, and under the name one quiet line
// of what the project is for, or without a description how many chats it has and its folder's name.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { useDescription } from "./look-store.ts";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { Hit, partsOf } from "./session-row.tsx";
import { Tiled } from "./tiled.ts";

/** Nothing of its own to drag: the row's link has the mention. */
const NOTHING = { current: undefined };

export function TwoLines({
	project,
	chats,
	folder,
	href,
	children,
}: {
	/** The project by its id on whichever Pi has it. */
	readonly project: string;
	readonly chats: number;
	/** Its folder's full path, where it has one. */
	readonly folder: string | undefined;
	/** Where the row leads. */
	readonly href: string;
	/** The row itself. */
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const description = useDescription(project);
	const own = folder?.split(/[/\\]/).findLast((part) => part !== "");
	const words = description ?? [t("chatCount", chats), own].filter(Boolean).join(" · ");
	return (
		<div className={styles.two} data-two-lines="">
			<Tiled value>{children}</Tiled>
			<div className={styles.second} data-second-line="">
				{/* A press on the second line is a press on the row, and its tooltip has the words whole. */}
				<Hit says={partsOf} to={{ href, drag: NOTHING }} />
				<span className={styles.about}>{words}</span>
			</div>
		</div>
	);
}
