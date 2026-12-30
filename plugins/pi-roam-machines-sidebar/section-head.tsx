// Projects or Chats: a heading that folds what is below it away and open again. Folded, it says how many there are and
// what goes on inside, from the lists the sidebar has anyway, and of the rows draws only what is on screen.

import { Button } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { KeyboardArrowDownIcon, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactNode, useCallback, useId, useLayoutEffect, useMemo, useState } from "react";
import styles from "./machines.module.css";
import { Inside, railRowOf } from "./machines-section.tsx";
import { Open } from "./open.ts";
import type { RemoteSession } from "./remote.ts";
import { useCurrent } from "./remote-route.ts";
import type { SectionName } from "./section-actions.ts";

type SessionRow = SelectionRow<WorkspaceId>;

export function Section({
	title,
	name,
	count,
	sessions,
	statuses,
	places,
	model,
	action,
	inSight,
	children,
}: {
	readonly title: string;
	readonly name: SectionName;
	/** How many it has: with a "+" where not all are read. */
	readonly count: string;
	/** This Pi's sessions in it, and what goes on in those of other machines. */
	readonly sessions: readonly SessionRow[];
	readonly statuses: readonly RemoteSession["status"][];
	/** This Pi's projects in it. */
	readonly places: readonly SessionRow[];
	readonly model: RailModel;
	readonly action: ReactNode;
	/** The rows of what is on screen, by the ids of those, while it is folded. */
	readonly inSight: (shown: ReadonlySet<string>) => ReactNode;
	readonly children: ReactNode;
}) {
	const id = useId();
	const [open, setOpen] = usePageSlot(Open, `section:${name}`);
	return (
		<section aria-labelledby={id} data-sidebar-section={name}>
			<div className={styles.sectionHead} data-folded={open ? undefined : ""}>
				<h2 className={styles.sectionTitle}>
					<Button
						aria-expanded={open}
						className={styles.sectionFold}
						data-section-fold={name}
						hierarchy="tertiary"
						onClick={() => setOpen(!open)}
					>
						<span id={id}>{title}</span>
						<KeyboardArrowDownIcon />
						{open ? null : (
							<>
								<Inside rows={sessions} statuses={statuses} />
								<span className={styles.sectionCount}>{count}</span>
							</>
						)}
					</Button>
				</h2>
				{action}
			</div>
			{open ? (
				children
			) : (
				<InSight model={model} rows={[...places, ...sessions]}>
					{inSight}
				</InSight>
			)}
		</section>
	);
}

/** Draws `children` of whatever of `rows`, and of another machine's Pi, is on screen. */
function InSight({
	rows,
	model,
	children,
}: {
	readonly rows: readonly SessionRow[];
	readonly model: RailModel;
	readonly children: (shown: ReadonlySet<string>) => ReactNode;
}) {
	const current = useCurrent();
	const [selected, setSelected] = useState<ReadonlySet<string>>(NONE);
	const tell = useCallback(
		(id: string, isOn: boolean) =>
			setSelected((was) => {
				if (was.has(id) === isOn) return was;
				const next = new Set(was);
				if (isOn) next.add(id);
				else next.delete(id);
				return next;
			}),
		[],
	);
	return (
		<>
			{rows.map((row) => (
				<Watch key={row.row} model={model} row={row} tell={tell} />
			))}
			{children(current === undefined ? selected : new Set([...selected, current]))}
		</>
	);
}

/** Tells whether `row` is the one on screen, as only its own hook knows; draws nothing. */
function Watch({
	row,
	model,
	tell,
}: {
	readonly row: SessionRow;
	readonly model: RailModel;
	readonly tell: (id: string, isOn: boolean) => void;
}) {
	const line = useMemo(() => railRowOf(row), [row]);
	const isOn = model.state.useSelected(line);
	const id = row.row;
	useLayoutEffect(() => {
		if (!isOn) return;
		tell(id, true);
		return () => tell(id, false);
	}, [isOn, id, tell]);
	return null;
}

const NONE: ReadonlySet<string> = new Set();
