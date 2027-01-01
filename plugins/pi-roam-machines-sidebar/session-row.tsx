// A session's row anywhere in the sidebar (machines, the usual tree, Pinned): the app's own row, with the session's
// state sign at its start and, at its end, the machine it runs elsewhere, its pull request, its flag and its time; and
// under it a second, quiet line only while it works or after it failed.
//
// The app's row is wrapped, not drawn again: its built-in component is read from the page's registry first, and only
// then is the wrapper put in its place, so its menu, marks and links stay the app's. Its look is the app's own, with
// the row's end line put in place of the time alone, so the time stays the app's too.

import {
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ChatBubbleIcon,
	Components,
	componentOf,
	plugin,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { markOf, reasonOf, useFailureWords, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, type DragEvent, useMemo, useRef } from "react";
import { useQuestion } from "./asked.tsx";
import { MachineWord, useSessionMachine } from "./machine-label.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { machinesPlugin } from "./plugin.ts";
import { lasted, type Progress, progressOf } from "./progress.ts";
import { BackMark, SnoozedEnd } from "./snooze-group.tsx";
import { useSnoozeOf } from "./snooze-store.ts";
import { StateSign } from "./state-sign.tsx";

/** The pull requests plugin's badge, by its name: it draws nothing while that plugin is off or not installed. */
const PullBadge = plugin("edgardo.pulls").component<{ readonly session: SessionId; readonly working: boolean }>(
	"badge",
);

type RowProps = { readonly row: RailRow; readonly model: RailModel };
type SessionRow = Extract<RailRow, { readonly kind: "workspace" }> & {
	readonly presence: { readonly kind: "present" };
};
type LineOf = ComponentType<{ readonly row: RailRow }> | undefined;

export function sessionRows(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, machinesPlugin.id("session-rows"), (self) => {
		const components = self.registry(Components);
		const wrapper = self.writable<ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, wrapper);
		const wrap = (now: typeof components.value) => {
			if (wrapper.value.length > 0) return;
			const BuiltIn = now.get(RailRowView.name)?.value.component as ComponentType<RowProps> | undefined;
			if (BuiltIn !== undefined) wrapper.set([componentOf(RailRowView, rowOver(BuiltIn), { replaces: true })]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

function isSession(row: RailRow): row is SessionRow {
	return row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name && row.presence.kind === "present";
}

function rowOver(BuiltIn: ComponentType<RowProps>) {
	return function SessionRowView({ row, model }: RowProps) {
		if (!isSession(row)) return <BuiltIn model={model} row={row} />;
		return <SessionLine BuiltIn={BuiltIn} model={model} row={row} />;
	};
}

/** One session: the app's row with its look, and under it the second line while it has one. */
function SessionLine({
	row,
	model,
	BuiltIn,
}: {
	readonly row: SessionRow;
	readonly model: RailModel;
	readonly BuiltIn: ComponentType<RowProps>;
}) {
	const line = model.look(row).line;
	const href = model.linkOf(row);
	const address = model.addressOf(href);
	const mention = model.mentionOf(row);
	// What the row's link does when dragged, for what lies over its words: the session's mention, and its address.
	const drag = useRef<Drag>(undefined);
	drag.current = (event) => {
		if (mention !== undefined)
			dragMentions(event.dataTransfer, { from: row.workspace, mentions: [mention] }, address);
		event.dataTransfer.setData("text/uri-list", address);
	};
	// One component for each row while its session stays: drawn again, it is the same row, not a new one.
	const End = useMemo(() => endLineOf(line, { href, drag }), [line, href]);
	const lined = useMemo(() => withEnd(model, row, End), [model, row, End]);
	return (
		<div className={styles.session} data-session-row="">
			<BuiltIn model={lined} row={row} />
			<SecondLine row={row} to={{ href, drag }} />
		</div>
	);
}

/** The model this row draws with: the app's own, with the state sign at its start and our end line at its end. */
function withEnd(model: RailModel, row: SessionRow, End: ComponentType<{ readonly row: RailRow }>): RailModel {
	return {
		...model,
		look: (each) => {
			if (each !== row) return model.look(each);
			const base = model.look(each);
			// A session that folds keeps its own fold: a fold needs its lead.
			if (base.lead !== "none") return { ...base, line: End };
			return { ...base, lead: "icon", icon: { kind: "row", component: SessionSign }, mark: undefined, line: End };
		},
	};
}

/** The session's state sign where a place's picture stands: the app's mark, for what the person chose. */
function SessionSign({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	return <StateSign reason={reasonOf(row.presence)} status={markOf(row.presence)} />;
}

type Drag = ((event: DragEvent) => void) | undefined;
/** Where a row leads: its address, and what dragging it carries. */
type To = { readonly href: string; readonly drag: { readonly current: Drag } };

function endLineOf(Time: LineOf, to: To) {
	return function SessionEndLine({ row }: { readonly row: RailRow }) {
		return <EndLine row={row} Time={Time} to={to} />;
	};
}

/**
 * The row's link once more, over words that stand above or beside the app's own link: a press, a tap or a click with a
 * modifier on them opens the session as anywhere on the row, and a pointer gets their words in a tooltip, also of what
 * found no room. Neither the keyboard nor a screen reader meets it: they have the row's link and the words.
 */
function Hit({ to, says }: { readonly to: To; readonly says: (hit: Element) => string }) {
	return (
		// biome-ignore lint/a11y/useAnchorContent: empty and hidden, the row's link says it all.
		<a
			aria-hidden="true"
			className={styles.hit}
			data-hit=""
			href={to.href}
			// Beside the app's line, as under a row's name, the row's menu is still what a right click means.
			onContextMenu={(event) => {
				const row = event.currentTarget.closest("[data-session-row]")?.querySelector("a[data-coding-row]");
				if (row == null || row.parentElement?.contains(event.currentTarget)) return;
				event.preventDefault();
				const { clientX, clientY } = event;
				row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY }));
			}}
			onDragStart={(event) => to.drag.current?.(event)}
			onMouseEnter={({ currentTarget }) => {
				currentTarget.title = says(currentTarget);
			}}
			tabIndex={-1}
		/>
	);
}

/** What the parts of a row's end say, each by its tooltip where it has one. */
const partsOf = (hit: Element) =>
	[...(hit.parentElement?.children ?? [])]
		.filter((part) => part !== hit)
		.map(
			(part) =>
				part.getAttribute("title") ?? part.querySelector("[title]")?.getAttribute("title") ?? part.textContent,
		)
		.filter(Boolean)
		.join(" · ");

/** The row's end: machine, pull request, flag, and its time, the app's; or a snoozed one, when it comes back. */
function EndLine({ row, Time, to }: { readonly row: RailRow; readonly Time: LineOf; readonly to: To }) {
	if (!isSession(row)) return Time === undefined ? null : <Time row={row} />;
	return <SessionEnd row={row} Time={Time} to={to} />;
}

function SessionEnd({ row, Time, to }: { readonly row: SessionRow; readonly Time: LineOf; readonly to: To }) {
	const session = sessionOf(row.workspace);
	const status = markOf(row.presence);
	const question = useQuestion(row.workspace);
	const snooze = useSnoozeOf(row);
	const machine = useSessionMachine(session);
	// Only where something has more to say than the row shows; elsewhere its words are under the app's link.
	const says = machine !== undefined || question !== undefined || snooze.kind !== "none";
	if (snooze.kind === "snoozed")
		return (
			<span className={styles.end}>
				<Hit says={partsOf} to={to} />
				<SnoozedEnd row={row} snooze={snooze} />
			</span>
		);
	return (
		<span className={styles.end}>
			{says ? <Hit says={partsOf} to={to} /> : null}
			{machine === undefined ? null : <MachineWord at={machine} />}
			<PullBadge session={session} working={status === "working"} />
			{question === undefined ? null : <Asks words={question.words} />}
			{snooze.kind === "back" ? <BackMark snooze={snooze} /> : null}
			{Time === undefined ? null : <Time row={row} />}
		</span>
	);
}

/** The second, quiet line: what it does now while it works, or why it failed. Nothing once it rests. */
function SecondLine({ row, to }: { readonly row: SessionRow; readonly to: To }) {
	const status = markOf(row.presence);
	if (status === "working") return <Working session={sessionOf(row.workspace)} to={to} />;
	if (status !== "failed") return null;
	const reason = reasonOf(row.presence);
	return reason === undefined ? null : <Why reason={reason} to={to} />;
}

/** Why it failed, in the words Pi gives for it; a reason it doesn't know, as it stands. */
function Why({ reason, to }: { readonly reason: string; readonly to: To }) {
	const said = useFailureWords({ reason });
	const words = said ?? reason.replaceAll("_", " ");
	return (
		<div className={styles.detail} data-session-detail="failed">
			<span className={styles.doing}>{words}</span>
			<Hit says={() => words} to={to} />
		</div>
	);
}

/** The flag of a session that asks, before the time; its question stands in the tooltip. */
function Asks({ words }: { readonly words: NonNullable<ReturnType<typeof useQuestion>>["words"] }) {
	const text = useMessageText();
	const { t } = useMessages(messages);
	const said = words === undefined ? undefined : typeof words === "string" ? words : text(words);
	return (
		<span
			aria-label={t("status_asks")}
			className={styles.flag}
			data-session-status="asks"
			role="img"
			title={said ?? t("status_asks")}
		>
			<ChatBubbleIcon />
		</span>
	);
}

const RUNS = ["conversations", "main"] as const;

/**
 * A working session: what its agent does now, in a quiet line under its name. The line stands as long as it works, also
 * before its agent has said anything, so that the rows below don't move.
 */
function Working({ session, to }: { readonly session: SessionId; readonly to: To }) {
	const agent = useSessionAgent(session, RUNS);
	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const progress = data === undefined ? undefined : progressOf(data.conversations.rows, data.main);
	return (
		<div className={styles.detail} data-session-detail="working">
			<Work progress={progress} to={to} />
		</div>
	);
}

function Work({ progress, to }: { readonly progress: Progress | undefined; readonly to: To }) {
	const { t } = useMessages(messages);
	const { doing, rounds, others, startedAt } = progress ?? {};
	const now =
		doing === undefined || doing.kind === "working"
			? []
			: [doing.kind === "using" ? t("doing_using", doing.tool) : t(`doing_${doing.kind}`)];
	const beside = others === undefined || others === 0 ? [] : [t("subagents", others)];
	const steps = rounds === undefined || rounds === 0 ? [] : [t("steps", rounds)];
	const said = [...now, ...beside].join(" · ") || t("status_working");
	// The words show what it does now; its steps and how long the run has taken stand in the tooltip, worked out when
	// pointed at, so that no timer runs.
	const all = () =>
		startedAt === undefined ? said : [...now, ...steps, ...beside, lasted(Date.now() - startedAt)].join(" · ");
	return (
		<>
			<span className={styles.doing}>{said}</span>
			<Hit says={all} to={to} />
		</>
	);
}
