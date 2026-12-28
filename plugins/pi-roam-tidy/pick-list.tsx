// The sessions to archive, to choose from: the finished ones, those with something to look at first, each with why, and
// those that stay. Used before archiving by hand and in an agent's proposal.

import { Button, Checkbox, Text } from "@earendil-works/elanor-react";
import { KeyboardArrowDownIcon, useMessages, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useId, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import type { Pick, Row } from "./own.ts";
import { isFixed, type Reason } from "./reasons.ts";
import styles from "./tidy.module.css";

/** Which of `rows` are ticked: those a person turned, else the finished ones. */
export function usePicks(rows: readonly Row[]) {
	const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map());
	return useMemo(() => {
		const isOn = (row: Row) => !isFixed(row.why) && (turned.get(row.session) ?? row.why.length === 0);
		return {
			isOn,
			turn: (which: readonly Row[], on: boolean) =>
				setTurned((before) => new Map([...before, ...which.map(({ session }) => [session, on] as const)])),
			// What they saw is what they agree to: anything found besides keeps a session where it is.
			picks: rows.filter(isOn).map(({ session, why }): Pick => ({ session, accepted: [...why] })),
		};
	}, [rows, turned]);
}

type Picks = ReturnType<typeof usePicks>;

export function PickList({
	rows,
	picks,
	places,
}: {
	readonly rows: readonly Row[];
	readonly picks: Picks;
	/** Whether each row says the place it is in. */
	readonly places: boolean;
}) {
	const { t } = useMessages(messages);
	const names = useTargetNames({ workspaces: places ? [...new Set(rows.map(({ place }) => place))] : [] });
	const placeOf = (row: Row) => (places ? names.workspaces.get(row.place)?.name : undefined);
	const finished = rows.filter(({ why }) => why.length === 0);
	const look = rows.filter(({ why }) => why.length > 0 && !isFixed(why));
	const stays = rows.filter(({ why }) => isFixed(why));
	const items = (of: readonly Row[]) =>
		of.map((row) => <Item key={row.session} on={picks.isOn(row)} place={placeOf(row)} row={row} turn={picks.turn} />);
	const allOn = finished.every(picks.isOn);
	return (
		<div className={styles.groups}>
			{finished.length === 0 ? null : (
				<Group
					action={
						finished.length < 2 ? null : (
							<Button density="compact" hierarchy="tertiary" onClick={() => picks.turn(finished, !allOn)}>
								{t(allOn ? "chooseNone" : "chooseAll")}
							</Button>
						)
					}
					count={finished.length}
					name="finished"
					title={t("finished")}
				>
					{items(finished)}
				</Group>
			)}
			{look.length === 0 ? null : (
				<Group count={look.length} name="look" note={t("lookNote")} title={t("look")}>
					{items(look)}
				</Group>
			)}
			{stays.length === 0 ? null : (
				<Folded count={stays.length} note={t("staysNote")} title={t("stays")}>
					{stays.map((row) => (
						<li className={styles.item} data-tidy-stays={row.session} key={row.session}>
							<Words place={placeOf(row)} row={row} />
						</li>
					))}
				</Folded>
			)}
		</div>
	);
}

function Group({
	title,
	count,
	note,
	action,
	name,
	children,
}: {
	readonly title: string;
	readonly count: number;
	readonly note?: string;
	readonly action?: ReactNode;
	readonly name: string;
	readonly children: ReactNode;
}) {
	const id = useId();
	return (
		<section aria-labelledby={id} data-tidy-group={name}>
			<div className={styles.groupHead}>
				<h3 className={styles.groupTitle} id={id}>
					{title} <span className={styles.count}>{count}</span>
				</h3>
				{note === undefined ? null : <Text className={styles.quiet}>{note}</Text>}
				{action}
			</div>
			<ul className={styles.items}>{children}</ul>
		</section>
	);
}

/** A list a press opens: what only stays needn't be read. */
export function Folded({
	title,
	count,
	note,
	children,
}: {
	readonly title: string;
	readonly count: number;
	readonly note?: string;
	readonly children: ReactNode;
}) {
	const id = useId();
	const [open, setOpen] = useState(false);
	return (
		<section data-tidy-group="stays">
			<Button
				aria-controls={id}
				aria-expanded={open}
				className={styles.foldHead}
				hierarchy="tertiary"
				onClick={() => setOpen(!open)}
			>
				<span className={styles.groupTitle}>
					{title} <span className={styles.count}>{count}</span>
				</span>
				<KeyboardArrowDownIcon />
			</Button>
			<div hidden={!open} id={id}>
				{note === undefined ? null : <Text className={styles.quiet}>{note}</Text>}
				<ul className={styles.items}>{children}</ul>
			</div>
		</section>
	);
}

function Item({
	row,
	place,
	on,
	turn,
}: {
	readonly row: Row;
	readonly place: string | undefined;
	readonly on: boolean;
	readonly turn: Picks["turn"];
}) {
	const id = useId();
	return (
		<li>
			<label className={styles.item} data-tidy-pick={row.session} htmlFor={id}>
				<Checkbox.Root checked={on} id={id} onCheckedChange={(now: boolean) => turn([row], now)}>
					<Checkbox.Indicator />
				</Checkbox.Root>
				<Words place={place} row={row} />
			</label>
		</li>
	);
}

/** A session's name, why it is where it stands, its place, and for how long nothing was new in it. */
export function Words({ row, place }: { readonly row: Row; readonly place: string | undefined }) {
	return (
		<>
			<span className={styles.words}>
				<span className={styles.name} title={row.name}>
					{row.name}
				</span>
				{row.why.length === 0 && place === undefined ? null : (
					<span className={styles.facts}>
						<Why until={row.until} why={row.why} />
						{place === undefined ? null : <span className={styles.place}>{place}</span>}
					</span>
				)}
			</span>
			<TimeAgo at={row.touchedAt} className={styles.time} />
		</>
	);
}

export function Why({ why, until }: { readonly why: readonly Reason[]; readonly until?: number | undefined }) {
	const { t } = useMessages(messages);
	return why.map((reason) => (
		<span className={styles.why} data-tidy-why={reason} key={reason}>
			{reason === "snoozed" && until !== undefined ? t("snoozedUntil", until) : t("why", reason)}
		</span>
	));
}
