// The tab: a session's commands in a list, or one of them whole, with the end of what it printed. That is text from a
// program: it is drawn as text alone.

import { Button, EmptyState, Heading, Text } from "@earendil-works/elanor-react";
import { checkValue, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	ArrowBackIcon,
	ErrorLine,
	type RouteShape,
	TerminalIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type SidePartProps, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef } from "react";
import { messages } from "./messages.ts";
import { type Calls, inLine, isAtWork, standing, useCommands, useNow, useOutput } from "./on-page.ts";
import { CommandId, type CommandRow } from "./own.ts";
import styles from "./shell.module.css";

export const commandRoute: RouteShape<CommandId | ""> = {
	parse: ([id, ...inner]) => {
		if (id === undefined) return { value: "", inner: [] };
		return checkValue(CommandId, id) === undefined ? { value: id as CommandId, inner } : undefined;
	},
	format: (id) => (id === "" ? [] : [id]),
};

export function Pane({ session, route }: SidePartProps<CommandId | "">) {
	const { t } = useMessages(messages);
	const read = useCommands(session);
	const rows = read.kind === "ready" ? read.value.commands : [];
	const waiting = read.kind === "ready" ? read.value.waiting : [];
	const isRunning = waiting.length > 0 || rows.some((row) => row.running);
	const now = useNow(isRunning);
	if (read.kind === "failed") return <ErrorLine text={read.error} />;
	if (read.kind === "loading") return <div aria-busy="true" className={styles.pane} data-shell-pane="loading" />;
	const shown = rows.find((row) => row.id === route.value);
	if (route.value !== "")
		return (
			<div className={styles.pane} data-shell-pane="one">
				<Button
					className={styles.back}
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={() => route.go("")}
				>
					{t("back")}
				</Button>
				{shown === undefined ? (
					<Text className={styles.quiet}>{t("noCommand")}</Text>
				) : (
					<Command
						calls={read.calls}
						key={shown.id}
						now={now}
						onRemoved={() => route.replace("")}
						row={shown}
						session={session}
					/>
				)}
			</div>
		);
	if (rows.length === 0 && waiting.length === 0)
		return (
			<div className={styles.pane} data-shell-pane="empty">
				<EmptyState.Root>
					<EmptyState.Illustration className={styles.emptyIcon}>
						<TerminalIcon aria-hidden />
					</EmptyState.Illustration>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={3}>{t("empty")}</EmptyState.Title>
							<EmptyState.Description>{t("emptyNote")}</EmptyState.Description>
						</EmptyState.Copy>
					</EmptyState.Body>
				</EmptyState.Root>
			</div>
		);
	return (
		<div className={styles.pane} data-shell-pane="list">
			{isRunning ? (
				<Text className={styles.quiet} data-shell-archive-note="">
					{t("archiveNote")}
				</Text>
			) : null}
			<ul aria-label={t("title")} className={styles.rows}>
				{waiting.map(({ call, command, startedAt }) => (
					<li className={styles.row} data-shell-call={call} key={call}>
						<span className={styles.waits}>
							<span className={styles.line}>{inLine(command)}</span>
							<span className={styles.quiet}>
								{t("waitsFor")} · {t("runsFor", Math.max(0, Math.floor((now - startedAt) / 1_000)))}
							</span>
						</span>
						<Act label={t("moveNamed", inLine(command))} act={(ctx) => read.calls.move({ call }, ctx)}>
							{t("move")}
						</Act>
					</li>
				))}
				{rows.map((row) => (
					<Row calls={read.calls} key={row.id} now={now} onOpen={() => route.go(row.id)} row={row} />
				))}
			</ul>
		</div>
	);
}

type RowProps = { readonly row: CommandRow; readonly calls: Calls; readonly now: number };

function Row({ row, calls, now, onOpen }: RowProps & { readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	const line = inLine(row.command);
	return (
		<li className={styles.row} data-shell-command={row.id}>
			<button className={styles.open} onClick={onOpen} type="button">
				<span className={styles.line}>{line}</span>
				<State now={now} row={row} />
			</button>
			{row.access !== "use" ? null : row.running ? (
				<StopIt calls={calls} row={row} />
			) : !isOwn(row) ? null : (
				<Act label={t("againNamed", line)} act={(ctx) => calls.restart({ id: row.id }, ctx)}>
					{t("again")}
				</Act>
			)}
		</li>
	);
}

/** Whether it is a command of its own, which can be started again: not a shell, nor what ran in one. */
const isOwn = ({ id }: CommandRow) => id.startsWith("cmd_") || id.startsWith("bash_");

function StopIt({ row, calls }: { readonly row: CommandRow; readonly calls: Calls }) {
	const { t } = useMessages(messages);
	const isShell = row.shell !== null;
	const line = inLine(row.command);
	return (
		<Act
			label={isShell ? t("closeNamed", line) : t("stopNamed", line)}
			act={(ctx) => calls.stop({ id: row.id }, ctx)}
		>
			{isShell ? t("close") : t("stop")}
		</Act>
	);
}

function State({ row, now }: { readonly row: CommandRow; readonly now: number }) {
	const { t } = useMessages(messages);
	const { words, isBad } = standing(row, now, t);
	return (
		<span className={styles.state} data-semantic={isBad ? "negative" : undefined} data-shell-state="">
			{row.running ? <WorkingMark className={styles.mark} working={isAtWork(row) && !row.isAway} /> : null}
			<span>{words}</span>
			{row.running ? null : (
				<span className={styles.ago}>
					<TimeAgo at={row.endedAt} />
				</span>
			)}
		</span>
	);
}

type ActFn = (ctx: Parameters<Calls["stop"]>[1]) => Promise<unknown>;

/** A button that does one thing at a time and says why it couldn't. */
function Act({
	act,
	label,
	children,
	after,
}: {
	readonly act: ActFn;
	readonly label: string;
	readonly children: string;
	readonly after?: () => void;
}) {
	const { run, pending, error } = useAction();
	return (
		<span className={styles.act}>
			<Button
				aria-label={label}
				className={styles.press}
				hierarchy="secondary"
				onClick={() =>
					void run(async (ctx) => {
						await act(ctx);
						after?.();
					})
				}
				pending={pending}
			>
				{children}
			</Button>
			{error === undefined ? null : <ErrorLine text={error} />}
		</span>
	);
}

function Command({
	row,
	calls,
	now,
	session,
	onRemoved,
}: RowProps & { readonly session: SessionId; readonly onRemoved: () => void }) {
	const { t } = useMessages(messages);
	const line = inLine(row.command);
	const { id } = row;
	return (
		<>
			<header className={styles.head}>
				<Heading className={styles.command} level={2} size={6}>
					{row.command}
				</Heading>
				<State now={now} row={row} />
				<Text className={styles.quiet}>{row.folder}</Text>
				{row.access === "use" ? (
					<div className={styles.acts}>
						{row.running ? (
							<>
								<StopIt calls={calls} row={row} />
								{isOwn(row) ? (
									<Act label={t("restartNamed", line)} act={(ctx) => calls.restart({ id }, ctx)}>
										{t("restart")}
									</Act>
								) : null}
							</>
						) : (
							<>
								{isOwn(row) ? (
									<Act label={t("againNamed", line)} act={(ctx) => calls.restart({ id }, ctx)}>
										{t("again")}
									</Act>
								) : null}
								<Act after={onRemoved} label={t("removeNamed", line)} act={(ctx) => calls.remove({ id }, ctx)}>
									{t("remove")}
								</Act>
							</>
						)}
					</div>
				) : (
					<Text className={styles.quiet}>{t("watchOnly")}</Text>
				)}
				{row.running ? (
					<Text className={styles.quiet}>
						{row.id.startsWith("bash_") ? `${t("moveNote")} ` : ""}
						{t("archiveNote")}
					</Text>
				) : null}
			</header>
			<Printed isRunning={row.running} id={id} session={session} />
		</>
	);
}

/** Its output, kept at its end while the reader is there. */
function Printed({
	session,
	id,
	isRunning,
}: {
	readonly session: SessionId;
	readonly id: CommandId;
	readonly isRunning: boolean;
}) {
	const { t } = useMessages(messages);
	const read = useOutput(session, id);
	const box = useRef<HTMLPreElement>(null);
	const isAtEnd = useRef(true);
	const text = read.kind === "ready" ? read.value.text : undefined;
	useLayoutEffect(() => {
		const element = box.current;
		if (element !== null && text !== undefined && isAtEnd.current) element.scrollTop = element.scrollHeight;
	}, [text]);
	if (read.kind === "failed") return <ErrorLine text={read.error} />;
	if (text === undefined) return null;
	if (text === "") return <Text className={styles.quiet}>{isRunning ? t("noOutput") : t("noOutputEnded")}</Text>;
	return (
		<>
			{read.kind === "ready" && read.value.isCut ? <Text className={styles.quiet}>{t("cut")}</Text> : null}
			<pre
				aria-label={t("output")}
				aria-live="off"
				className={styles.output}
				data-shell-output=""
				onScroll={({ currentTarget: at }) => {
					isAtEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 24;
				}}
				ref={box}
				role="log"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard has to reach it
				tabIndex={0}
			>
				{text}
			</pre>
		</>
	);
}
