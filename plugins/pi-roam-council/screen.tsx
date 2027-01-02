// A council's page: a question to put and what was discussed, or one discussion with its follow-ups. Which of them shows
// is in the address, so each discussion has a link.

import { Button, ButtonLink, Heading, IconButton, Text } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ConfirmPopover,
	DeleteIcon,
	ErrorLine,
	type RouteShape,
	SettingsIcon,
	type ThingViewProps,
	useAction,
	useLinks,
	useMessages,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { ASKED, type CouncilKind, type DiscussionId, type Turn } from "./contract.ts";
import styles from "./council.module.css";
import { Face } from "./face.tsx";
import { messages } from "./messages.ts";
import { type Read, useRead } from "./on-page.ts";
import { outcomeText } from "./prompts.ts";
import { QuestionForm } from "./question.tsx";
import { useReadMark } from "./read-mark.ts";
import { TurnView } from "./turn-view.tsx";

/** The discussion that shows; `null`: the council itself. */
export const councilRoute: RouteShape<DiscussionId | null> = {
	parse: ([discussion, ...rest]) =>
		// Any text: one that names no discussion here says so.
		rest.length > 0 ? undefined : { value: (discussion as DiscussionId | undefined) ?? null, inner: [] },
	format: (discussion) => (discussion === null ? [] : [discussion]),
};

export const READ = ["setup", "revision"] as const;
type Props = ThingViewProps<typeof CouncilKind, typeof READ, DiscussionId | null>;
type Looks = Read<Awaited<ReturnType<NonNullable<Props["held"]["can"]["read"]>["look"]>>>;

export function CouncilScreen({ held, route, workspace, thing }: Props) {
	const read = held.can.read;
	const { setup } = held.data;
	// Asked again with the address: a model may have gone since.
	const looks: Looks = useRead(held, JSON.stringify(setup), route.value, (ctx) => read!.look({}, ctx));
	const mark = useReadMark(workspace, thing);
	const props = { held, route, workspace, thing, looks, markRead: mark.read };
	return (
		<div className={styles.page} data-council={route.value === null ? "council" : "discussion"}>
			<div className={styles.column}>
				<ErrorLine text={mark.error} />
				{route.value === null ? (
					<Council {...props} />
				) : (
					<Discussion key={route.value} {...props} id={route.value} />
				)}
			</div>
		</div>
	);
}

/** What the council's page and a discussion on it are given. */
type Shown = Props & {
	readonly looks: Looks;
	/** Raises the reader's read mark on this council. */
	readonly markRead: (at: Turn["endedAt"]) => void;
};

function Council({ held, route, workspace, thing, looks, markRead }: Shown) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { read, ask } = held.can;
	const { setup, revision } = held.data;
	const name = useTargetNames({ things: [thing] }).things.get(thing)?.name;
	const past = useRead(held, "past", revision, (ctx) => read!.discussions({}, ctx));
	const rows = past.value?.rows;
	const members = looks.value?.members;
	return (
		<>
			<div className={styles.head}>
				<Heading level={1} size={4}>
					{name ?? t("kind")}
				</Heading>
				<ButtonLink
					density="compact"
					hierarchy="tertiary"
					href={links.href({ kind: "thing", workspace, thing }, { kind: "settings" })}
					iconStart={<SettingsIcon />}
				>
					{t("edit")}
				</ButtonLink>
			</div>
			<ul aria-label={t("members")} className={styles.seats}>
				{setup.members.map(({ model, role }, at) => (
					// Seats have no name of their own: two may be the same.
					// biome-ignore lint/suspicious/noArrayIndexKey: the number is what a member is known by
					<li className={styles.seatChip} key={at}>
						<Face member={at} />
						<span className={styles.seatWords}>
							<span className={styles.model}>{members?.[at]?.name ?? model.model}</span>
							{role === "" ? null : <span className={styles.quiet}>{role}</span>}
						</span>
					</li>
				))}
			</ul>
			{ask === undefined ? (
				<Text className={styles.quiet}>{t("readOnly")}</Text>
			) : (
				<QuestionForm
					key={JSON.stringify(setup)}
					looks={looks.value}
					of={held}
					put={async (asked, ctx) => {
						// Before the call, so leaving at once still counts.
						markRead(ASKED);
						route.go((await ask.put(asked, ctx)).discussion);
					}}
					setup={setup}
				/>
			)}
			<ErrorLine text={looks.error} />
			<section aria-label={t("past")} className={styles.past}>
				<Heading level={2} size={6}>
					{t("past")}
				</Heading>
				<ErrorLine text={past.error} />
				{rows === undefined ? null : rows.length === 0 ? (
					<Text className={styles.quiet}>{t("none")}</Text>
				) : (
					<ul className={styles.rows}>
						{rows.map(({ discussion, title, turns, state, at }) => (
							<li key={discussion}>
								<button
									className={styles.row}
									data-council-discussion={discussion}
									onClick={() => route.go(discussion)}
									type="button"
								>
									<span className={styles.rowTitle}>{title}</span>
									<span className={styles.rowState} data-state={state}>
										{state === "done" ? "" : t("state", state)}
									</span>
									<span className={styles.rowLine}>{t("rowLine", at, turns)}</span>
								</button>
							</li>
						))}
					</ul>
				)}
			</section>
		</>
	);
}

function Discussion({ held, route, looks, markRead, id: discussion }: Shown & { readonly id: DiscussionId }) {
	const { t } = useMessages(messages);
	const { read, ask, edit } = held.can;
	const { setup, revision } = held.data;
	const action = useAction(held);
	const { value, error } = useRead(held, discussion, revision, (ctx) => read!.discussion({ discussion }, ctx));
	const turns = value?.turns ?? [];
	const last = turns.at(-1);
	// The outcome on top is shown.
	const answered = last?.state === "done" ? last.endedAt : undefined;
	useEffect(() => {
		if (answered !== undefined) markRead(answered);
	}, [answered, markRead]);
	const acts = ask && {
		stop: () => void action.run((ctx) => ask.stop({ discussion }, ctx)),
		resume: (member?: number) => {
			markRead(ASKED);
			void action.run((ctx) => ask.resume({ discussion, ...(member === undefined ? {} : { member }) }, ctx));
		},
		pending: action.pending,
	};
	return (
		<>
			<div className={styles.head}>
				<Button
					density="compact"
					hierarchy="tertiary"
					iconStart={<ChevronLeftIcon />}
					onClick={() => route.go(null)}
				>
					{t("past")}
				</Button>
				{edit === undefined || last === undefined ? null : (
					<ConfirmPopover
						act={t("removeAct")}
						onConfirm={async (ctx) => {
							await edit.remove({ discussion }, ctx);
							route.replace(null);
						}}
						text={t("removeText")}
						title={t("remove")}
						trigger={
							<IconButton aria-label={t("remove")} density="compact" hierarchy="tertiary">
								<DeleteIcon />
							</IconButton>
						}
					/>
				)}
			</div>
			<ErrorLine text={error ?? action.error} />
			{turns.slice(0, -1).map((turn) => (
				<Earlier key={turn.turn} markRead={markRead} turn={turn} />
			))}
			{last === undefined ? null : <TurnView acts={acts} key={last.turn} turn={last} />}
			{ask === undefined || last === undefined || last.state === "running" ? null : (
				<QuestionForm
					before={Math.max(
						1,
						turns.reduce((sum, turn) => sum + sizeOf(turn), 0),
					)}
					key={`${last.turn} ${JSON.stringify(setup)}`}
					looks={looks.value}
					of={held}
					put={(asked, ctx) => {
						markRead(ASKED);
						return ask.put({ ...asked, discussion }, ctx);
					}}
					setup={setup}
				/>
			)}
		</>
	);
}

/** How many characters of `turn` a follow-up brings along. */
const sizeOf = ({ question, material, outcome }: Turn) =>
	question.length + material.length + (outcome === null ? 0 : outcomeText(outcome).length);

/** A question that others came after: folded to its line. */
function Earlier({ turn, markRead }: { readonly turn: Turn; readonly markRead: Shown["markRead"] }) {
	const [isOpen, setOpen] = useState(false);
	return (
		<details
			className={styles.earlier}
			onToggle={(event) => {
				setOpen(event.currentTarget.open);
				if (event.currentTarget.open && turn.state === "done") markRead(turn.endedAt);
			}}
		>
			<summary>{turn.question}</summary>
			{isOpen ? <TurnView acts={undefined} turn={turn} /> : null}
		</details>
	);
}
