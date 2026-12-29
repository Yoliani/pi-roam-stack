// A conversation's view, in the look of Pi's own transcript: the lines in the conversation's column, the field in the
// dock below it. What the harness wrote is drawn as Markdown, never as HTML (Elanor's Markdown shows raw HTML as
// written); its calls and thinking are the transcript's rows, and every harness's calls are the same rows, whatever
// their own protocol calls them. The list follows its end while the reader is at it.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import {
	Button,
	Collapsible,
	Composer,
	type ComposerValue,
	CopyButton,
	Message,
	Notice,
	Stack,
	Text,
	Ticker,
} from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type Action,
	AutoAwesomeIcon,
	BuildIcon,
	DeleteIcon,
	DraftIcon,
	EditIcon,
	ErrorLine,
	ExpandMoreIcon,
	PublicIcon,
	SearchIcon,
	SubdirectoryArrowRightIcon,
	TerminalIcon,
	type ThingViewProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { TranscriptColumn, TranscriptDock, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, memo, useLayoutEffect, useRef, useState } from "react";
import type { ConversationKind, Entry, Permission, ToolKind } from "./contract.ts";
import styles from "./conversation.module.css";
import { HarnessFooter } from "./harness-footer.tsx";
import { HARNESSES } from "./harnesses.ts";
import { messages } from "./messages.ts";

/** What the view reads: its registration's `read` (`web.tsx`). */
export const CONVERSATION_READ = ["conversation"] as const;

type Held = ThingViewProps<typeof ConversationKind, typeof CONVERSATION_READ>["held"];
type Approve = NonNullable<Held["can"]["approve"]>;
type ToolEntry = Extract<Entry, { kind: "tool" }>;

/** How near the end counts as at it, in pixels. */
const AT_END = 40;

/** Each tool kind's icon, as the transcript's call rows have them: a terminal for a command, a pencil for an edit. */
const TOOL_ICONS: Readonly<Record<ToolKind, ComponentType>> = {
	read: DraftIcon,
	edit: EditIcon,
	delete: DeleteIcon,
	move: SubdirectoryArrowRightIcon,
	search: SearchIcon,
	execute: TerminalIcon,
	think: AutoAwesomeIcon,
	fetch: PublicIcon,
	other: BuildIcon,
};

/** A call's state: version 1 stored ACP's own words, and either is read here. */
function toolState(status: string): string {
	switch (status) {
		case "in_progress":
			return "running";
		case "completed":
			return "done";
		case "failed":
			return "error";
		default:
			return status;
	}
}

export function ConversationScreen({
	held,
	workspace,
}: ThingViewProps<typeof ConversationKind, typeof CONVERSATION_READ>) {
	const { harness, machine, folder, status, error, entries, permissions } = held.data.conversation;
	const { title, billing } = HARNESSES[harness];
	const { t } = useMessages(messages);
	const action = useAction(held);
	const list = useRef<HTMLDivElement>(null);
	const following = useRef(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when what is shown changes.
	useLayoutEffect(() => {
		if (following.current && list.current !== null) list.current.scrollTop = list.current.scrollHeight;
	}, [entries, permissions]);
	return (
		<div className={styles.view} data-harness={harness} data-harness-status={status}>
			{/* The list follows its end itself, as a transcript's does (`data-follows-end`). */}
			<div
				className={styles.scroller}
				data-follows-end=""
				onScroll={({ currentTarget: at }) => {
					following.current = at.scrollHeight - at.scrollTop - at.clientHeight < AT_END;
				}}
				ref={list}
				tabIndex={-1}
			>
				<TranscriptColumn>
					{/* Select all's region (`data-selectable`): every row drawn. */}
					<div className={styles.content} data-selectable="">
						<Text className={styles.secondary}>
							{title} · {machine !== "" && <MachineName machine={machine} workspace={workspace} />}
							{folder}
						</Text>
						{entries.length === 0 && <Text className={styles.secondary}>{t("empty", title, billing)}</Text>}
						{entries.map((entry, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: lines are added at the end and never reordered.
							<div className={styles.row} key={index}>
								<Line entry={entry} live={status !== "idle"} />
							</div>
						))}
						{permissions.map((permission) => (
							<div className={styles.row} key={permission.id}>
								<Question action={action} approve={held.can.approve} permission={permission} />
							</div>
						))}
					</div>
				</TranscriptColumn>
			</div>
			{/* Always there: a region that comes with its words is often not read out. */}
			<div aria-live="polite" className={styles.announced}>
				{status === "waiting" ? t("waiting") : ""}
			</div>
			<TranscriptDock>
				{error !== "" && (
					<Notice.Root semantic="negative">
						<Notice.Icon />
						<Notice.Title>{error}</Notice.Title>
					</Notice.Root>
				)}
				{status !== "idle" && <StatusLine status={status} title={title} />}
				<HarnessComposer action={action} held={held} />
				<ErrorLine text={action.error} />
			</TranscriptDock>
		</div>
	);
}

/** The other machine a conversation works on, by its name. */
function MachineName({ machine, workspace }: { readonly machine: string; readonly workspace: WorkspaceId }) {
	const machines = useMachines(workspace);
	const row = machines.kind === "ready" ? machines.rows.find((one) => one.machine === machine) : undefined;
	return row === undefined ? null : `${row.name}: `;
}

/** One line of a conversation, drawn anew only when it changed. */
export const Line = memo(function Line({ entry, live }: { readonly entry: Entry; readonly live: boolean }) {
	switch (entry.kind) {
		case "user":
			return <UserLine text={entry.text} />;
		case "agent":
			return <Answer text={entry.text} />;
		case "notice":
			return <Text className={styles.secondary}>{entry.text}</Text>;
		case "thought":
			return <Thought text={entry.text} />;
		case "tool":
			return <Tool entry={entry} live={live} />;
	}
});

/** What the reader wrote, as the transcript's own messages: a bubble at the end side, its line breaks kept. */
function UserLine({ text }: { readonly text: string }) {
	const { t } = useMessages(messages);
	return (
		<Message.Root align="end" aria-label={t("you")} aria-roledescription={t("message")} data-harness-user="">
			<Message.Bubble>
				<Message.Text showLessLabel={t("showLess")} showMoreLabel={t("showMore")}>
					<p className={styles.said}>{text}</p>
				</Message.Text>
			</Message.Bubble>
		</Message.Root>
	);
}

/** The harness's answer: Markdown, as an answer in Pi's transcript, with Copy under it. */
function Answer({ text }: { readonly text: string }) {
	const { t } = useMessages(messages);
	return (
		<article className={styles.answer} data-harness-answer="">
			<div className={styles.markdown} data-harness-markdown="">
				<Markdown breaks text={text} />
			</div>
			<div className={styles.answerFoot}>
				<CopyButton aria-label={t("copyAnswer")} copiedLabel={t("copied")} value={text} />
			</div>
		</article>
	);
}

/** The harness's thinking, as the transcript's thought row: a line that opens its whole. */
function Thought({ text }: { readonly text: string }) {
	const { t } = useMessages(messages);
	return (
		<Collapsible.Root className={styles.foldRow} data-harness-thought="">
			<Ticker.Root active={false} live={false}>
				<Ticker.Line className={styles.line} render={(line) => <Collapsible.Trigger {...line} />}>
					<Ticker.Viewport>
						<Ticker.Item value="thought">
							<AutoAwesomeIcon />
							<span className={styles.verb}>{t("thought")}</span>
						</Ticker.Item>
					</Ticker.Viewport>
					<Ticker.End aria-hidden>
						<ExpandMoreIcon className={styles.fold} />
					</Ticker.End>
				</Ticker.Line>
			</Ticker.Root>
			<Collapsible.Panel>
				<Text className={styles.thinking}>{text}</Text>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** A tool call as the transcript's step row: its kind's icon, its title, and what it was asked and answered on opening. */
function Tool({ entry, live }: { readonly entry: ToolEntry; readonly live: boolean }) {
	const { t } = useMessages(messages);
	const state = toolState(entry.status);
	const running = live && (state === "pending" || state === "running");
	const failed = state === "error";
	const Icon = TOOL_ICONS[entry.tool ?? "other"];
	const detail = [entry.input ?? "", entry.output].filter((text) => text !== "");
	return (
		<Collapsible.Root className={styles.foldRow} data-harness-call={entry.call} data-harness-tool={state}>
			<Ticker.Root active={running} live={false}>
				<Ticker.Line className={styles.line} render={(line) => <Collapsible.Trigger {...line} />}>
					<Ticker.Viewport>
						<Ticker.Item semantic={failed ? "negative" : "neutral"} value={entry.call}>
							<Icon />
							<span className={styles.verb}>{entry.title}</span>
							{failed ? (
								<span className={styles.extra} data-semantic="negative">
									{t("toolFailed")}
								</span>
							) : null}
							{state === "cancelled" ? <span className={styles.extra}>{t("toolStopped")}</span> : null}
						</Ticker.Item>
					</Ticker.Viewport>
					<Ticker.End aria-hidden>
						<ExpandMoreIcon className={styles.fold} />
					</Ticker.End>
				</Ticker.Line>
			</Ticker.Root>
			{detail.length === 0 ? null : (
				<Collapsible.Panel>
					<div className={styles.toolDetail}>
						{detail.map((text, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: the call's input and output do not change.
							<pre className={styles.detail} key={index}>
								{text}
							</pre>
						))}
					</div>
				</Collapsible.Panel>
			)}
		</Collapsible.Root>
	);
}

/** The running turn in the dock: the working line while it works, the state said otherwise. */
function StatusLine({ status, title }: { readonly status: string; readonly title: string }) {
	const { t } = useMessages(messages);
	if (status !== "working")
		return <Text className={styles.secondary}>{status === "starting" ? t("starting", title) : t("waiting")}</Text>;
	return (
		<Ticker.Root active live={false}>
			<Ticker.Line className={styles.line}>
				<span className={styles.working}>
					<WorkingMark working />
				</span>
				<Ticker.Viewport>
					<Ticker.Item value="working">
						<BuildIcon />
						{t("working")}
					</Ticker.Item>
				</Ticker.Viewport>
			</Ticker.Line>
		</Ticker.Root>
	);
}

/** A tool call the harness asks about: all of what it would do, and its answers for those who may approve. */
function Question({
	permission,
	approve,
	action,
}: {
	readonly permission: Permission;
	readonly approve: Approve | undefined;
	readonly action: Action;
}) {
	return (
		<section aria-label={permission.title} className={styles.question} data-harness-question={permission.id}>
			<Text className={styles.label}>{permission.title}</Text>
			<pre className={styles.detail}>{permission.detail}</pre>
			{approve !== undefined && (
				<Stack direction="row" gap="small" wrap="wrap">
					{permission.options.map(({ id, name, allows }) => (
						<Button
							hierarchy={allows ? "primary" : "secondary"}
							key={id}
							onClick={() => action.run((ctx) => approve.answer({ permission: permission.id, option: id }, ctx))}
							pending={action.pending}
						>
							{name}
						</Button>
					))}
				</Stack>
			)}
		</section>
	);
}

/** The prompt as text: no chips are made here. */
const toText = (value: ComposerValue) => Composer.valueToText(value, (chip) => chip.label);

/**
 * The composer, as Pi's session composer: the field with Send (Stop while a turn runs), and the footer with the
 * harness's logo and its settings. Without Send it shows the footer alone.
 */
function HarnessComposer({ held, action }: { readonly held: Held; readonly action: Action }) {
	const { t } = useMessages(messages);
	const [value, setValue] = useState<ComposerValue>([]);
	const send = useAction(held);
	const { harness, status, settings } = held.data.conversation;
	const { title } = HARNESSES[harness];
	const write = held.can.write;
	const approve = held.can.approve;
	const idle = status === "idle";
	const footer = (
		<HarnessFooter
			action={action}
			configure={
				approve === undefined
					? undefined
					: (id, next) => void action.run((ctx) => approve.configure({ id, value: next }, ctx))
			}
			harness={harness}
			settings={settings}
		/>
	);
	if (write === undefined) return <div className={styles.footer}>{footer}</div>;
	const submit = async (now: ComposerValue) => {
		const text = toText(now);
		if (!idle || text.trim() === "") return;
		const result = await send.run((ctx) => write.prompt({ text }, ctx));
		// Kept when refused, and when the person typed on.
		if (result.kind === "done") setValue((typed) => (toText(typed) === text ? [] : typed));
	};
	return (
		<Composer.Root onSubmit={(now) => void submit(now)} onValueChange={setValue} toText={toText} value={value}>
			<Composer.Panel className={styles.composer} data-composer="">
				<Composer.InputGroup data-composer-field="">
					<Composer.Prompt aria-label={t("prompt", title)} maxRows={12} placeholder={t("prompt", title)} />
					<Composer.Controls className={styles.controls}>
						{idle ? (
							<Composer.Submit
								aria-label={t("send")}
								disabled={send.pending || toText(value).trim() === ""}
								key="send"
							/>
						) : (
							<Composer.Stop
								aria-label={t("stop")}
								key="stop"
								onClick={() => void send.run((ctx) => write.stop(ctx))}
							/>
						)}
					</Composer.Controls>
				</Composer.InputGroup>
				<Composer.Footer data-composer-footer="">{footer}</Composer.Footer>
			</Composer.Panel>
			<ErrorLine text={send.error} />
		</Composer.Root>
	);
}
