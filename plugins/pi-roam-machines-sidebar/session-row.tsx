// A session's row anywhere in the sidebar (machines, the usual tree, Pinned): the app's own row, and under it a line
// with what goes on there and its pull request. The line is there only while it has something to say.
//
// The app's row is wrapped, not drawn again: its built-in component is read from the page's registry first, and only
// then is the wrapper put in its place, so its menu, marks and links stay the app's.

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
	CheckIcon,
	Components,
	componentOf,
	ErrorIcon,
	plugin,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, reasonOf, type SessionStatus, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useSyncExternalStore } from "react";
import { useQuestion } from "./asked.tsx";
import { SessionMachine } from "./machine-label.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { machinesPlugin } from "./plugin.ts";
import { lasted, type Progress, progressOf } from "./progress.ts";
import { BackMark, SnoozedLine } from "./snooze-group.tsx";
import { useSnoozeOf } from "./snooze-store.ts";

/** The pull requests plugin's badge, by its name: it draws nothing while that plugin is off or not installed. */
const PullBadge = plugin("edgardo.pulls").component<{ readonly session: SessionId; readonly working: boolean }>(
	"badge",
);

type RowProps = { readonly row: RailRow; readonly model: RailModel };
type SessionRow = Extract<RailRow, { readonly kind: "workspace" }> & {
	readonly presence: { readonly kind: "present" };
};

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

function rowOver(BuiltIn: ComponentType<RowProps>) {
	return function SessionRowView({ row, model }: RowProps) {
		if (!isSession(row)) return <BuiltIn model={model} row={row} />;
		return (
			<div className={styles.session}>
				<BuiltIn model={model} row={row} />
				<Detail row={row} />
			</div>
		);
	};
}

function isSession(row: RailRow): row is SessionRow {
	return row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name && row.presence.kind === "present";
}

/** The line under a session's name: its status in a word, what there is to say of it, and its pull request. */
function Detail({ row }: { readonly row: SessionRow }) {
	const session = sessionOf(row.workspace);
	const status = markOf(row.presence);
	const question = useQuestion(row.workspace);
	const snooze = useSnoozeOf(row);
	if (snooze.kind === "snoozed") return <SnoozedLine row={row} snooze={snooze} />;
	const quiet = question === undefined && status === "idle";
	return (
		<div className={styles.detail} data-session-detail={question === undefined ? status : "asks"}>
			{snooze.kind === "back" ? <BackMark alone={quiet} snooze={snooze} /> : null}
			{question !== undefined ? (
				<Asks words={question.words} />
			) : status === "working" ? (
				<Working session={session} />
			) : (
				<Rests reason={reasonOf(row.presence)} status={status} />
			)}
			<SessionMachine session={session} />
			<PullBadge session={session} working={status === "working"} />
		</div>
	);
}

/** A status as an icon and a word. */
export function Status({ of }: { readonly of: "working" | "asks" | "failed" | "unread" }) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.label} data-session-status={of}>
			{of === "working" ? (
				<WorkingMark working />
			) : of === "asks" ? (
				<ChatBubbleIcon />
			) : of === "failed" ? (
				<ErrorIcon />
			) : (
				<CheckIcon />
			)}
			{t(`status_${of}`)}
		</span>
	);
}

function Said({ children }: { readonly children: string }) {
	return (
		<span className={styles.doing} title={children}>
			{children}
		</span>
	);
}

function Asks({ words }: { readonly words: NonNullable<ReturnType<typeof useQuestion>>["words"] }) {
	const text = useMessageText();
	return (
		<>
			<Status of="asks" />
			{words === undefined ? null : <Said>{typeof words === "string" ? words : text(words)}</Said>}
		</>
	);
}

/** A session not at work: that it failed and why, or that an answer waits; an idle one says nothing. */
function Rests({ status, reason }: { readonly status: SessionStatus; readonly reason: string | undefined }) {
	if (status !== "failed" && status !== "unread") return null;
	return (
		<>
			<Status of={status} />
			{status === "failed" && reason !== undefined ? <Said>{reason.replaceAll("_", " ")}</Said> : null}
		</>
	);
}

const RUNS = ["conversations", "main"] as const;

/** A working session: what its agent does now, how long the run has taken, and who works beside it. */
function Working({ session }: { readonly session: SessionId }) {
	const agent = useSessionAgent(session, RUNS);
	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const progress = data === undefined ? undefined : progressOf(data.conversations.rows, data.main);
	return (
		<>
			<Status of="working" />
			{progress === undefined ? null : <Work progress={progress} />}
		</>
	);
}

function Work({ progress }: { readonly progress: Progress }) {
	const { t } = useMessages(messages);
	const { doing, startedAt, rounds, others } = progress;
	const time = useSyncExternalStore(everySecond, () => lasted(Date.now() - startedAt));
	// "Working" is the label's word already.
	const now =
		doing.kind === "working"
			? []
			: [doing.kind === "using" ? t("doing_using", doing.tool) : t(`doing_${doing.kind}`)];
	const beside = others === 0 ? [] : [t("subagents", others)];
	const steps = rounds === 0 ? [] : [t("steps", rounds)];
	return (
		<>
			<span className={styles.doing} title={[...now, ...steps, ...beside, time].join(" · ")}>
				{[...now, ...beside].join(" · ")}
			</span>
			<span className={styles.time}>{time}</span>
		</>
	);
}

/** One clock for every working row, running only while there is one. */
const ticking = new Set<() => void>();
let clock: ReturnType<typeof setInterval> | undefined;

function everySecond(tick: () => void): () => void {
	ticking.add(tick);
	clock ??= setInterval(() => {
		for (const each of ticking) each();
	}, 1000);
	return () => {
		ticking.delete(tick);
		if (ticking.size > 0) return;
		clearInterval(clock);
		clock = undefined;
	};
}
