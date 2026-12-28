// What the sidebar shows of snoozes: the folded group of those that are away, each with when it comes back; the mark of
// one that is back, until it is opened; and what a place says whose sessions are all snoozed.

import { Button } from "@earendil-works/elanor-react";
import { bool, type SelectionRow, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { RailAction, RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactNode, useState } from "react";
import { SnoozeIcon } from "./icons.tsx";
import { useKnown } from "./known.ts";
import machines from "./machines.module.css";
import { depth, FoldLine, Session } from "./machines-section.tsx";
import { messages } from "./messages.ts";
import { web } from "./open.ts";
import styles from "./snooze.module.css";
import { formOf, type Snooze } from "./snooze.ts";
import { openSnooze, useShown } from "./snooze-sheet.tsx";
import { bringBack, isListed, snoozeNow, useKeeper, useSnoozedIn } from "./snooze-store.ts";

type SessionRow = SelectionRow<WorkspaceId>;

/** Its fold, kept per person and device as the others: closed until asked. */
const SnoozedOpen = web.pageSlot<boolean>("snoozed", { initial: false, stored: { version: 1, schema: bool() } });

/** The snoozed sessions of every project in one group, at the end of the sidebar's lists. */
export function SnoozedGroup({
	rows,
	model,
	root,
}: {
	readonly rows: readonly SessionRow[];
	readonly model: RailModel;
	readonly root: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(SnoozedOpen, root);
	if (rows.length === 0) return null;
	return (
		<section aria-label={t("snoozed")} data-snoozed-count={rows.length} data-sidebar-section="snoozed">
			<FoldLine end={rows.length} icon={<SnoozeIcon />} onToggle={setOpen} open={open} title={t("snoozed")} />
			{open ? (
				<div style={depth(0)}>
					{rows.map((row) => (
						<Session key={row.row} model={model} row={row} />
					))}
				</div>
			) : null}
		</section>
	);
}

/** Ends the snoozes that are over; draws nothing. One for the sidebar, whichever way it groups. */
export function SnoozeKeeper({ root }: { readonly root: WorkspaceId }) {
	useKeeper(root, useShown());
	return null;
}

/** The line under a snoozed session's name, in the group and in Pi's own tree: until when, where it is, and back. */
export function SnoozedLine({
	row,
	snooze,
}: {
	readonly row: Extract<RailRow, { readonly kind: "workspace" }>;
	readonly snooze: Extract<Snooze, { readonly kind: "snoozed" }>;
}) {
	const { t } = useMessages(messages);
	const { nest } = useKnown();
	const [error, setError] = useState<string>();
	const [pending, setPending] = useState(false);
	const project = nest.nameOf.get(nest.keyOf.get(row.path.at(-2) ?? "") ?? "");
	const { until } = snooze;
	const words = until === 0 ? t("untilNeeded") : t("until", until, formOf(until, Date.now()));
	const all = [words, ...(project === undefined ? [] : [project])].join(" · ");
	return (
		<>
			<div className={machines.detail} data-snoozed-until={until}>
				<span className={machines.doing} title={all}>
					{all}
				</span>
				<Button
					aria-label={t("bringBackOf", row.name)}
					className={styles.back}
					density="compact"
					hierarchy="tertiary"
					onClick={async () => {
						setPending(true);
						setError(await bringBack(sessionOf(row.workspace)));
						setPending(false);
					}}
					pending={pending}
				>
					{t("bringBack")}
				</Button>
			</div>
			<ErrorLine text={error} />
		</>
	);
}

/** On a session that is back: a word where its line has no other, else the icon alone. */
export function BackMark({
	snooze,
	alone,
}: {
	readonly snooze: Extract<Snooze, { readonly kind: "back" }>;
	readonly alone: boolean;
}) {
	const { t } = useMessages(messages);
	const why = t("backWhy", snooze.why);
	return alone ? (
		<span className={machines.label} data-snooze-back={snooze.why} title={why}>
			<SnoozeIcon />
			{t("isBack")}
		</span>
	) : (
		<span aria-label={why} className={styles.mark} data-snooze-back={snooze.why} role="img" title={why}>
			<SnoozeIcon />
		</span>
	);
}

/** What a place without a session to show says: that it has none, or how many of them are snoozed. */
export function Nothing({ places, children }: { readonly places: readonly string[]; readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const count = useSnoozedIn(places);
	return count === 0 ? children : t("snoozedCount", count);
}

const isSession = (row: RailRow, kind: string) =>
	row.kind === "workspace" &&
	row.workspaceKind === kind &&
	row.presence.kind === "present" &&
	isListed(row.path.at(-2), row.presence.marks);

/** The items in a session's menu; `kind`: the sessions'. */
export const snoozeActions = (kind: string): readonly RailAction[] => [
	{
		id: web.id("bring-back"),
		title: messages.message("bringBack"),
		icon: SnoozeIcon,
		order: 71,
		appliesTo: (row) => isSession(row, kind) && snoozeNow(row).kind === "snoozed",
		run: async ({ workspace }) => {
			const error = await bringBack(sessionOf(workspace));
			if (error !== undefined) throw new Error(error);
		},
	},
	{
		id: web.id("snooze"),
		title: messages.message("snoozeMenu"),
		icon: SnoozeIcon,
		order: 72,
		appliesTo: (row) => isSession(row, kind),
		run: async ({ workspace }) => openSnooze(workspace),
	},
];
