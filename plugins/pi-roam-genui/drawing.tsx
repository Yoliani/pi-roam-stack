// What an agent composed, where it stands: in the chat, or in the panel beside it.

import { EmptyState } from "@earendil-works/elanor-react";
import type { JsonValue, SessionId } from "@earendil-works/pi-roam/v1";
import { DockToRightIcon, ErrorLine, useHeld, useMessages, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { type SidePartProps, type ToolCall, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { SessionPanel } from "./contract.ts";
import styles from "./genui.module.css";
import { type Drawing, DrawingContext } from "./kept.ts";
import { messages } from "./messages.ts";
import { Parts } from "./parts.tsx";
import { type Composed, type Part, readComposed } from "./spec.ts";
import { PanelPane } from "./web-plugin.ts";

export function Composition(props: {
	readonly composed: Composed;
	readonly session: SessionId;
	readonly place: string;
	readonly panel?: boolean;
}) {
	const { composed, session, place, panel = false } = props;
	const { t } = useMessages(messages);
	const { title, items, left } = composed;
	const drawing = useMemo((): Drawing => ({ session, place, panel, title }), [session, place, panel, title]);
	return (
		<DrawingContext value={drawing}>
			<figure
				className={styles.composed}
				data-genui={panel ? "panel" : "chat"}
				data-wide={isWide(items) || undefined}
			>
				{title === "" ? null : (
					<figcaption className={styles.title} dir="auto">
						{title}
					</figcaption>
				)}
				<Parts items={items} />
				{left === 0 ? null : <p className={styles.quiet}>{t("left", left)}</p>}
			</figure>
		</DrawingContext>
	);
}

/** Whether it takes the whole width of the chat: what stands side by side needs it, a form reads better without. */
const isWide = (items: readonly Part[]): boolean =>
	items.some(
		(part) =>
			part.type === "columns" ||
			part.type === "diagram" ||
			(part.type === "table" && part.columns.length > 3) ||
			(part.type === "stats" && part.stats.length > 3) ||
			(part.type === "tabs" && part.tabs.some((tab) => isWide(tab.items))) ||
			(part.type === "fold" && isWide(part.items)),
	);

/** A call in the transcript. */
export function ComposedCard({ call }: { readonly call: ToolCall }) {
	const { session, toolCall } = call;
	const args = call.args.kind === "object" ? call.args.value : undefined;
	const composed = useMemo(() => readComposed(args), [args]);
	const side = useSessionSide();
	// Without a place beside the chat, the panel's content stands in it.
	if (composed.panel && side !== undefined)
		return <InPanel empties={composed.items.length === 0} open={() => side.open(PanelPane)} title={composed.title} />;
	return composed.items.length === 0 ? null : <Composition composed={composed} place={toolCall} session={session} />;
}

function InPanel({
	title,
	empties,
	open,
}: {
	readonly title: string;
	readonly empties: boolean;
	readonly open: () => void;
}) {
	const { t } = useMessages(messages);
	if (empties) return <p className={styles.quiet}>{t("emptied")}</p>;
	return (
		<button className={styles.inPanel} data-genui="opener" onClick={open} type="button">
			<DockToRightIcon aria-hidden />
			<span dir="auto">{title || t("panel")}</span>
			<small>{t("openPanel")}</small>
		</button>
	);
}

const SHOWN = ["shown"] as const;

/** The panel, in the session's area. */
export function PanelView({ session }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionPanel, { session }, SHOWN);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <ErrorLine text={hold.why ?? t("noPanel")} />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <PanelContent session={session} shown={hold.held.data.shown} />;
	}
}

function PanelContent({
	session,
	shown,
}: {
	readonly session: SessionId;
	readonly shown: { readonly at: number; readonly args: JsonValue } | null;
}) {
	const { t } = useMessages(messages);
	const args = shown?.args;
	const composed = useMemo(() => readComposed(args), [args]);
	if (shown === null || composed.items.length === 0)
		return (
			<div className={styles.emptyPanel}>
				<EmptyState.Root>
					<EmptyState.Illustration>
						<ViewAgendaIcon aria-hidden />
					</EmptyState.Illustration>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={2}>{t("panelEmpty")}</EmptyState.Title>
							<EmptyState.Description>{t("panelEmptyHow")}</EmptyState.Description>
						</EmptyState.Copy>
					</EmptyState.Body>
				</EmptyState.Root>
			</div>
		);
	return (
		// biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls by keyboard
		<div className={styles.pane} data-selectable tabIndex={0}>
			<Composition composed={composed} panel place="panel" session={session} />
			<p className={styles.quiet}>{t("updated", shown.at)}</p>
		</div>
	);
}
