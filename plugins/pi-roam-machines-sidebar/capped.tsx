// A long list of sessions, short until asked: its newest rows, what goes on now, and the one on screen.

import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { Fragment, type ReactNode, useState } from "react";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";

/** How many rows always show. */
const SHOWN = 6;

type Row = {
	readonly key: string;
	/** Shows however old it is: a session that works, failed or has an unread answer. */
	readonly keep: boolean;
	readonly row: ReactNode;
	/** What stands in its place while it is among the older ones; left out: itself, hidden by the stylesheet. */
	readonly older?: ReactNode;
};

export function Capped({ children }: { readonly children: readonly Row[] }) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const older = children.filter(({ keep }, index) => index >= SHOWN && !keep).length;
	// One row is no longer than the button that would hide it.
	const cut = older > 1;
	return (
		<>
			{children.map(({ key, keep, row, older: instead }, index) => {
				const isOlder = cut && index >= SHOWN && !keep && !all;
				if (isOlder && instead !== undefined) return <Fragment key={key}>{instead}</Fragment>;
				return (
					// The stylesheet hides these rows, but the one on screen.
					<div data-older={isOlder ? "" : undefined} key={key}>
						{row}
					</div>
				);
			})}
			{cut ? (
				<Button aria-expanded={all} className={styles.more} hierarchy="tertiary" onClick={() => setAll(!all)}>
					{all ? t("fewer") : t("older", older)}
				</Button>
			) : null}
		</>
	);
}
