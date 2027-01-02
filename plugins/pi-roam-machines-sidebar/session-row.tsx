// A session's row anywhere in the sidebar (machines, the usual tree, Pinned). Its first line is the app's own row: the
// session's state sign, its name and its time. A second, quiet line stands under it when there is something to say:
// that it needs you, what it does or why it failed, its pull request, that it is back from a snooze, and the machine it
// runs on elsewhere.
//
// The app's row is wrapped, not drawn again: its built-in component is read from the page's registry first, and only
// then is the wrapper put in its place, so its menu, marks and links stay the app's. The link covers both lines.

import {
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type WorkspaceId,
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
import { type ComponentType, createContext, type DragEvent, useContext, useMemo, useRef, useState } from "react";
import { useQuestion } from "./asked.tsx";
import { useFitted } from "./fit.ts";
import { MachineWord, useSessionMachine } from "./machine-label.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { machinesPlugin } from "./plugin.ts";
import { lasted, type Progress, progressOf } from "./progress.ts";
import { NONE, type Snooze } from "./snooze.ts";
import { BackMark, Returns } from "./snooze-group.tsx";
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

/** What both lines of a row read of its session, read once. */
const Said = createContext<{ readonly snooze: Snooze; readonly machine: ReturnType<typeof useSessionMachine> }>({
	snooze: NONE,
	machine: undefined,
});

/** One session: the app's row with its look, and under it the second line. */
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
	// What lies over the row's words drags as its link does.
	const drag = useRef<Drag>(undefined);
	drag.current = dragOf(row.workspace, mention, address);
	// In the list that Quiet look's Activity opens a row is one line, all at its end: Activity has its own line under it.
	const [listed, setListed] = useState(false);
	const snooze = useSnoozeOf(row);
	const machine = useSessionMachine(sessionOf(row.workspace));
	const said = useMemo(() => ({ snooze, machine }), [snooze, machine]);
	// One component for each row while its session stays: drawn again, it is the same row, not a new one.
	const End = useMemo(() => endLineOf(line, { href, drag }, listed), [line, href, listed]);
	const lined = useMemo(() => withEnd(model, row, End), [model, row, End]);
	return (
		<Said.Provider value={said}>
			<div
				className={styles.session}
				data-session-row=""
				ref={(element) => {
					if (element !== null && element.closest("[data-look-popover]") !== null) setListed(true);
				}}
			>
				<BuiltIn model={lined} row={row} />
				{listed ? null : <SecondLine row={row} to={{ href, drag }} />}
			</div>
		</Said.Provider>
	);
}

/** What a drag of the link of the row of `from` carries, for what lies over its words: its mention, and its address. */
export const dragOf =
	(from: WorkspaceId, mention: ReturnType<RailModel["mentionOf"]>, address: string): Drag =>
	(event) => {
		if (mention !== undefined) dragMentions(event.dataTransfer, { from, mentions: [mention] }, address);
		event.dataTransfer.setData("text/uri-list", address);
	};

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

export type Drag = ((event: DragEvent) => void) | undefined;
/** Where a row leads: its address, and what dragging it carries. */
type To = { readonly href: string; readonly drag: { readonly current: Drag } };

function endLineOf(Time: LineOf, to: To, listed: boolean) {
	return function SessionEndLine({ row }: { readonly row: RailRow }) {
		if (!isSession(row)) return Time === undefined ? null : <Time row={row} />;
		return <SessionEnd listed={listed} row={row} Time={Time} to={to} />;
	};
}

/**
 * The row's link once more, over words it would otherwise cover, so that a pointer gets them in a tooltip, also what
 * found no room. A press on it is a press on the row. Neither the keyboard nor a screen reader meets it: they have the
 * row's link and the words.
 */
export function Hit({ to, says }: { readonly to: To; readonly says: (hit: Element) => string }) {
	return (
		// biome-ignore lint/a11y/useAnchorContent: empty and hidden, the row's link says it all.
		<a
			aria-hidden="true"
			className={styles.hit}
			data-hit=""
			href={to.href}
			// Over the second line it is beside the app's line, whose menu a right click still means.
			onContextMenu={(event) => {
				const row = event.currentTarget
					.closest("[data-session-row], [data-two-lines]")
					?.querySelector("a[data-coding-row]");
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

/** What the words beside the tooltip's link say, each by its own tooltip where it has one. */
export const partsOf = (hit: Element) =>
	[...(hit.parentElement?.children ?? [])]
		.flatMap((part) => (part.hasAttribute("data-rest") ? [...part.children] : [part]))
		.filter((part) => part !== hit)
		.map((part) => {
			const said = part instanceof HTMLElement && part.title !== "" ? part.title : part.textContent;
			// A working line's words also say how long the run has taken, worked out now, so that no timer runs.
			const since = part instanceof HTMLElement ? part.dataset.since : undefined;
			return since === undefined ? said : `${said} · ${lasted(Date.now() - Number(since))}`;
		})
		.filter(Boolean)
		.join(" · ");

/**
 * The first line's end: the app's time, or for a snoozed session when it comes back; before either the machine's word,
 * which the stylesheet takes away where the row has a second line. In Activity's list everything stands here.
 */
function SessionEnd({
	row,
	Time,
	to,
	listed,
}: {
	readonly row: SessionRow;
	readonly Time: LineOf;
	readonly to: To;
	readonly listed: boolean;
}) {
	const { snooze, machine } = useContext(Said);
	const snoozed = snooze.kind === "snoozed";
	// A snoozed one says when it comes back where its time would stand.
	const time = snoozed ? <Returns row={row} snooze={snooze} /> : Time === undefined ? null : <Time row={row} />;
	if (!listed && !snoozed && machine === undefined) return time;
	return (
		<span className={styles.end}>
			{machine === undefined ? null : <Hit says={partsOf} to={to} />}
			{machine === undefined ? null : <MachineWord at={machine} />}
			{listed && !snoozed ? <Listed row={row} snooze={snooze} /> : null}
			{time}
		</span>
	);
}

/** What else stands at a row's end in Activity's list: the pull request, the flag and the mark of one that is back. */
function Listed({ row, snooze }: { readonly row: SessionRow; readonly snooze: Snooze }) {
	const question = useQuestion(row.workspace);
	return (
		<>
			<PullBadge session={sessionOf(row.workspace)} working={markOf(row.presence) === "working"} />
			{question === undefined ? null : <Asks words={question.words} />}
			{snooze.kind === "back" ? <BackMark snooze={snooze} /> : null}
		</>
	);
}

/**
 * The second line, in this order: that it needs you, what it does or why it failed, its pull request, the mark of one
 * that is back, the machine. Whether it shows is what the row has, not its width: the stylesheet hides it while only the
 * machine would stand there.
 */
function SecondLine({ row, to }: { readonly row: SessionRow; readonly to: To }) {
	const session = sessionOf(row.workspace);
	const status = markOf(row.presence);
	const question = useQuestion(row.workspace);
	const { snooze, machine } = useContext(Said);
	const reason = status === "failed" ? reasonOf(row.presence) : undefined;
	const fitted = useFitted();
	return (
		<div
			className={styles.detail}
			data-session-detail={status === "working" || status === "failed" ? status : ""}
			ref={fitted.line}
		>
			<i aria-hidden="true" className={styles.probe} ref={fitted.probe} />
			{/* Always: a press anywhere on the line opens the session, whatever stands there. */}
			<Hit says={partsOf} to={to} />
			{question === undefined ? null : <Asks words={question.words} />}
			{/* What gives way before the machine does (fit.ts). */}
			<div className={styles.rest} data-rest="">
				{status === "working" ? <Working session={session} /> : null}
				{status === "failed" ? <Why reason={reason} /> : null}
				<PullBadge session={session} working={status === "working"} />
				{snooze.kind === "back" ? <BackMark snooze={snooze} /> : null}
			</div>
			{machine === undefined ? null : <MachineWord at={machine} />}
		</div>
	);
}

/** Why it failed, in the words Pi gives for it; a reason it doesn't know, as it stands; with none, that it failed. */
function Why({ reason }: { readonly reason: string | undefined }) {
	const { t } = useMessages(messages);
	const said = useFailureWords({ reason: reason ?? "" });
	const why = reason === undefined ? t("status_failed") : (said ?? reason.replaceAll("_", " "));
	return <span className={styles.doing}>{why}</span>;
}

/** That a session needs you: its flag and, on the second line, the words. Its question stands in the tooltip. */
function Asks({ words }: { readonly words: NonNullable<ReturnType<typeof useQuestion>>["words"] }) {
	const text = useMessageText();
	const { t } = useMessages(messages);
	const said = words === undefined ? undefined : typeof words === "string" ? words : text(words);
	return (
		<span className={styles.flag} data-session-status="asks" title={said ?? t("needsYou")}>
			<ChatBubbleIcon />
			<span>{t("needsYou")}</span>
		</span>
	);
}

const RUNS = ["conversations", "main"] as const;

/** A working session: what its agent does now; before the agent has said anything, that it works. */
function Working({ session }: { readonly session: SessionId }) {
	const agent = useSessionAgent(session, RUNS);
	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const progress = data === undefined ? undefined : progressOf(data.conversations.rows, data.main);
	return <Work progress={progress} />;
}

function Work({ progress }: { readonly progress: Progress | undefined }) {
	const { t } = useMessages(messages);
	const { doing, rounds, others, startedAt } = progress ?? {};
	const now =
		doing === undefined || doing.kind === "working"
			? []
			: [doing.kind === "using" ? t("doing_using", doing.tool) : t(`doing_${doing.kind}`)];
	const beside = others === undefined || others === 0 ? [] : [t("subagents", others)];
	const steps = rounds === undefined || rounds === 0 ? [] : [t("steps", rounds)];
	const said = [...now, ...beside].join(" · ") || t("status_working");
	// The words show what it does now; its steps stand in the tooltip, and how long the run has taken (partsOf).
	return (
		<span className={styles.doing} data-since={startedAt} title={[...now, ...steps, ...beside].join(" · ") || said}>
			{said}
		</span>
	);
}
