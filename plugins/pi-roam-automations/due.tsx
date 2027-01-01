// What says that a reminder is due, wherever its person is in Pi: a row in the sidebar with its words, since when, and how
// many there are. Collapsed, the sidebar has a bell with the count instead; and while neither is in sight (a phone with its drawer
// closed, another app, the row scrolled away) the title bar has that bell. Each only leads to the page: nothing opens by
// itself, covers what is read or takes the focus.

import { Tooltip } from "@earendil-works/elanor-react";
import { formatNumber } from "@earendil-works/pi-roam/v1";
import { type Command, createPortal, useCommand, useLinks, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type ReactNode, useEffect, useId, useState, useSyncExternalStore } from "react";
import styles from "./automations.module.css";
import { BellIcon } from "./bell.tsx";
import { plainly } from "./hidden.ts";
import { messages } from "./messages.ts";
import { usePageTarget, useReminders } from "./on-page.ts";
import { automationsPlugin } from "./plugin.ts";

export const NewReminder: Command = {
	id: automationsPlugin.id("new-reminder"),
	title: messages.message("addReminder"),
	icon: BellIcon,
};

type Due = { readonly count: number; readonly first: string; readonly since: number; readonly href: string };

/** What is due, and the way to it; `undefined`: nothing is. */
function useDue(): Due | undefined {
	const reminders = useReminders();
	const links = useLinks();
	const page = usePageTarget();
	const due = reminders.kind === "ready" ? reminders.value.filter((row) => row.due) : [];
	if (due[0] === undefined || page === undefined) return undefined;
	return {
		count: due.length,
		first: due[0].from === null ? due[0].text : plainly(due[0].text),
		since: due[0].dueAt,
		href: links.href(page, { kind: "piece", piece: [] }),
	};
}

/** The top of the collapsed sidebar. It has no slot for others: where it isn't found, the title bar has the bell. */
const COMPACT = "[data-coding-compact-top]";

/** How many of the sidebar's say it now. */
let saying = 0;
const watchers = new Set<() => void>();
function say(change: number): void {
	saying += change;
	for (const watcher of [...watchers]) watcher();
}
const watch = (watcher: () => void) => {
	watchers.add(watcher);
	return () => watchers.delete(watcher);
};

/** The reminders' row; while none is due, `otherwise` has the line. */
export function DueRow({ otherwise }: { readonly otherwise: ReactNode }) {
	const { t } = useMessages(messages);
	const due = useDue();
	const when = useId();
	const [row, setRow] = useState<HTMLElement | null>(null);
	/** Where it is in sight: in its row, or in the collapsed sidebar's top. */
	const [place, setPlace] = useState<"row" | Element | null>(null);
	useEffect(() => {
		if (row === null) return setPlace(null);
		// The sidebar keeps its rows while it is collapsed, and a phone's drawer while it is closed.
		const observer = new IntersectionObserver((entries) => {
			setPlace(entries.at(-1)?.isIntersecting === true ? "row" : document.querySelector(COMPACT));
		});
		observer.observe(row);
		return () => observer.disconnect();
	}, [row]);
	useEffect(() => {
		if (place === null) return;
		say(1);
		return () => say(-1);
	}, [place]);
	if (due === undefined) return otherwise;
	// Read when the row is drawn: no clock runs for it.
	const today = new Date(due.since).toDateString() === new Date().toDateString();
	return (
		<>
			<a
				aria-describedby={when}
				aria-label={t("dueCount", due.count, due.first)}
				className={`${styles.rail} ${styles.line}`}
				data-reminders-due={due.count}
				href={due.href}
				ref={setRow}
			>
				<BellIcon />
				<span className={styles.railName}>{due.first}</span>
				<span className={styles.railWhen} id={when}>
					{t("railDue", due.since, today)}
				</span>
				{due.count > 1 ? <span className={styles.badge}>{formatNumber(due.count)}</span> : null}
			</a>
			{place === null || place === "row" ? null : createPortal(<Bell due={due} side="inline-end" />, place)}
		</>
	);
}

function Bell({ due, side }: { readonly due: Due; readonly side: "bottom" | "inline-end" }) {
	const { t } = useMessages(messages);
	const label = t("dueCount", due.count, due.first);
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					// biome-ignore lint/a11y/useAnchorContent: the trigger renders the bell inside it; the label names it.
					<a aria-label={label} className={styles.bell} data-reminders-bell={side} href={due.href} />
				}
			>
				<BellIcon />
				<span className={styles.badge}>{formatNumber(due.count)}</span>
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side={side}>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** How long a page may take to draw its sidebar before the title bar has the bell, in ms. */
const SETTLES = 400;

/** On every page of Pi, for a person: the command for a new one, and the title bar's bell. */
export function RemindersHold() {
	return useMe()?.kind === "person" ? <Hold /> : null;
}

function Hold() {
	const links = useLinks();
	const page = usePageTarget();
	const due = useDue();
	const said = useSyncExternalStore(watch, () => saying > 0);
	const [settled, setSettled] = useState(false);
	useEffect(() => {
		if (said) return setSettled(false);
		const timer = setTimeout(() => setSettled(true), SETTLES);
		return () => clearTimeout(timer);
	}, [said]);
	useCommand(
		NewReminder,
		page === undefined ? undefined : () => links.open(page, { kind: "piece", piece: ["reminder", "new"] }),
	);
	if (due === undefined || said || !settled) return null;
	return (
		<TitleBarItem id={automationsPlugin.id("reminders")}>
			<Bell due={due} side="bottom" />
		</TitleBarItem>
	);
}
