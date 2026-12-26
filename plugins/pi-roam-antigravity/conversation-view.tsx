// A conversation's view: its lines, the questions it asks a person, and the field to answer it, with its settings. The
// list follows its end while the reader is at it. Antigravity's answers are drawn as Markdown (raw HTML in them as text), the
// rest as text.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, CopyButton, Notice, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { type Action, ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState } from "react";
import type { ConversationKind, Entry, Permission, Setting } from "./contract.ts";
import styles from "./conversation.module.css";
import { messages } from "./messages.ts";

/** What the view reads: its registration's `read` (`web.tsx`). */
export const CONVERSATION_READ = ["conversation"] as const;

type Held = ThingViewProps<typeof ConversationKind, typeof CONVERSATION_READ>["held"];
type Approve = NonNullable<Held["can"]["approve"]>;

/** How near the end counts as at it, in pixels. */
const AT_END = 40;

export function ConversationScreen({ held }: ThingViewProps<typeof ConversationKind, typeof CONVERSATION_READ>) {
	const { folder, status, error, entries, permissions, settings } = held.data.conversation;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const list = useRef<HTMLDivElement>(null);
	const following = useRef(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when what is shown changes.
	useLayoutEffect(() => {
		if (following.current && list.current !== null) list.current.scrollTop = list.current.scrollHeight;
	}, [entries, permissions]);
	return (
		<div className={styles.view} data-antigravity-status={status}>
			<div
				className={styles.entries}
				onScroll={({ currentTarget: at }) => {
					following.current = at.scrollHeight - at.scrollTop - at.clientHeight < AT_END;
				}}
				ref={list}
			>
				<Text className={styles.secondary}>{folder}</Text>
				{entries.length === 0 && <Text className={styles.secondary}>{t("empty")}</Text>}
				{entries.map((entry, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: lines are added at the end and never reordered.
					<Line entry={entry} key={index} />
				))}
				{permissions.map((permission) => (
					<Question action={action} approve={held.can.approve} key={permission.id} permission={permission} />
				))}
			</div>
			{error !== "" && (
				<Notice.Root semantic="negative">
					<Notice.Icon />
					<Notice.Title>{error}</Notice.Title>
				</Notice.Root>
			)}
			{status !== "idle" && (
				<Text aria-live="polite" className={styles.secondary}>
					{t(status)}
				</Text>
			)}
			<Prompt held={held} />
			<Settings action={action} approve={held.can.approve} settings={settings} />
			<ErrorLine text={action.error} />
		</div>
	);
}

function Line({ entry }: { readonly entry: Entry }) {
	const { t } = useMessages(messages);
	switch (entry.kind) {
		case "user":
			return (
				<article aria-label={t("you")} className={styles.user}>
					{entry.text}
				</article>
			);
		case "agent":
			return (
				<article className={styles.answer} data-antigravity-answer="">
					<Markdown breaks text={entry.text} />
					<div>
						<CopyButton aria-label={t("copyAnswer")} copiedLabel={t("copied")} value={entry.text} />
					</div>
				</article>
			);
		case "notice":
			return <Text className={styles.secondary}>{entry.text}</Text>;
		case "thought":
			return (
				<details className={styles.secondary}>
					<summary>{t("thought")}</summary>
					<div className={styles.text}>{entry.text}</div>
				</details>
			);
		case "tool":
			return (
				<details className={styles.secondary} data-antigravity-tool={entry.status}>
					<summary>
						{entry.title} · {entry.status}
					</summary>
					<pre className={styles.detail}>{entry.output}</pre>
				</details>
			);
	}
}

/** A tool call Antigravity asks about: all of what it would do, and its answers for those who may approve. */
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
		<section aria-label={permission.title} className={styles.question} data-antigravity-question={permission.id}>
			<Text>{permission.title}</Text>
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

function Prompt({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	const action = useAction(held);
	const write = held.can.write;
	if (write === undefined) return null;
	const idle = held.data.conversation.status === "idle";
	const send = async () => {
		if (!idle || text.trim() === "") return;
		const sent = text;
		const result = await action.run((ctx) => write.prompt({ text: sent }, ctx));
		// Kept when refused, and when the person typed on.
		if (result.kind === "done") setText((now) => (now === sent ? "" : now));
	};
	return (
		<Stack gap="xSmall">
			<TextArea
				aria-label={t("prompt")}
				onKeyDown={(event) => {
					// Enter that ends an input method's word sends nothing.
					if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
					event.preventDefault();
					void send();
				}}
				onValueChange={(value: string) => setText(value)}
				placeholder={t("prompt")}
				rows={3}
				value={text}
			/>
			<Stack direction="row" gap="small">
				{idle ? (
					<Button disabled={text.trim() === ""} hierarchy="primary" onClick={send} pending={action.pending}>
						{t("send")}
					</Button>
				) : (
					<Button onClick={() => action.run((ctx) => write.stop(ctx))} pending={action.pending}>
						{t("stop")}
					</Button>
				)}
			</Stack>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Antigravity's settings as it lists them (model, thinking level, mode); read-only without Approve. */
function Settings({
	settings,
	approve,
	action,
}: {
	readonly settings: readonly Setting[];
	readonly approve: Approve | undefined;
	readonly action: Action;
}) {
	if (settings.length === 0) return null;
	return (
		<div className={styles.settings}>
			{settings.map(({ id, name, value, options }) => (
				<label key={id}>
					{name}{" "}
					<select
						className={styles.select}
						disabled={approve === undefined || action.pending}
						onChange={(event) => {
							const next = event.currentTarget.value;
							void action.run(async (ctx) => approve?.configure({ id, value: next }, ctx));
						}}
						value={value}
					>
						{options.map((option) => (
							<option key={option.value} value={option.value}>
								{option.name}
							</option>
						))}
					</select>
				</label>
			))}
		</div>
	);
}
