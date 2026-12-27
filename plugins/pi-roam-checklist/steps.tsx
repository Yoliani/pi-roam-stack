// The whole list. At rest a row is its mark and its words. The mark ticks a step off; a press on the words opens the row
// for its words, its place and Remove, one row at a time: the same with a finger, a mouse and the keyboard.

import { Button, IconButton, Input } from "@earendil-works/elanor-react";
import { epochOf, formatTime } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	CheckIcon,
	ChevronRightIcon,
	CloseIcon,
	DeleteIcon,
	ErrorIcon,
	ErrorLine,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { isOver, progressOf } from "./book.ts";
import styles from "./checklist.module.css";
import { type List, STEPS_MAX, type Step, TEXT_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Activity, Edits } from "./on-page.ts";

export function Checklist({
	list,
	earlier,
	edits,
	activity,
}: {
	readonly list: List | null;
	readonly earlier: readonly List[];
	readonly edits: Edits;
	readonly activity: Activity;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState<number>();
	const closing = useAction(edits);
	return (
		<div className={styles.list} data-checklist="">
			{list === null ? null : (
				<ul className={styles.steps}>
					{list.steps.map((step, index) => (
						<Row
							activity={activity}
							after={list.steps[index + 1]?.id}
							before={index === 0 ? undefined : (list.steps[index - 2]?.id ?? 0)}
							edits={edits}
							isOpen={open === step.id}
							key={step.id}
							onOpen={(isOpen) => setOpen(isOpen ? step.id : undefined)}
							step={step}
						/>
					))}
				</ul>
			)}
			{list === null || edits === undefined ? null : (
				<>
					{list.steps.length < STEPS_MAX ? <Add edits={edits} last={list.steps.at(-1)?.id ?? 0} /> : null}
					<div className={styles.foot}>
						<span className={styles.quiet}>{t("told")}</span>
						{isOver(list) ? null : (
							<Button
								className={styles.end}
								density="compact"
								hierarchy="tertiary"
								onClick={() => void closing.run((ctx) => edits.end({}, ctx))}
								pending={closing.pending}
							>
								{t("end")}
							</Button>
						)}
					</div>
					<ErrorLine text={closing.error} />
				</>
			)}
			{edits === undefined ? <p className={styles.quiet}>{t("readOnly")}</p> : null}
			{earlier.length === 0 ? null : <Earlier lists={earlier} />}
		</div>
	);
}

/** `before` and `after`: the steps it would stand behind once moved up or down; none at that end. */
function Row({
	step,
	before,
	after,
	edits,
	activity,
	isOpen,
	onOpen,
}: {
	readonly step: Step;
	readonly before: number | undefined;
	readonly after: number | undefined;
	readonly edits: Edits;
	readonly activity: Activity;
	readonly isOpen: boolean;
	readonly onOpen: (isOpen: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edits);
	const words = useRef<HTMLButtonElement>(null);
	const [isBack, setIsBack] = useState(false);
	useEffect(() => {
		if (isBack && !isOpen) words.current?.focus();
		if (!isOpen) setIsBack(false);
	}, [isBack, isOpen]);
	const close = () => {
		setIsBack(true);
		onOpen(false);
	};
	const { id, state, text } = step;
	const isDone = state === "done";
	return (
		<li className={styles.step} data-checklist-step={state}>
			{edits === undefined ? (
				<span aria-hidden className={styles.mark}>
					<StepMark activity={activity} step={step} />
				</span>
			) : (
				<button
					aria-label={t("tick", text)}
					aria-pressed={isDone}
					className={styles.mark}
					onClick={() => void action.overlap((ctx) => edits.tick({ id, done: !isDone }, ctx))}
					type="button"
				>
					<StepMark activity={activity} step={step} />
				</button>
			)}
			<div className={styles.body}>
				{edits !== undefined && isOpen ? (
					<Editor
						after={after}
						before={before}
						edits={edits}
						onClose={close}
						run={(call) => void action.overlap(call)}
						step={step}
					/>
				) : edits === undefined ? (
					<StepWords activity={activity} step={step} />
				) : (
					<button
						aria-expanded={false}
						className={styles.words}
						onClick={() => onOpen(true)}
						ref={words}
						type="button"
					>
						<StepWords activity={activity} step={step} />
					</button>
				)}
				<ErrorLine text={action.error} />
			</div>
		</li>
	);
}

type Call = Parameters<ReturnType<typeof useAction>["overlap"]>[0];

function Editor({
	step: { id, text },
	before,
	after,
	edits,
	run,
	onClose,
}: {
	readonly step: Step;
	readonly before: number | undefined;
	readonly after: number | undefined;
	readonly edits: NonNullable<Edits>;
	readonly run: (call: Call) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState(text);
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => field.current?.focus(), []);
	const save = () => {
		const next = draft.trim();
		if (next !== "" && next !== text) run((ctx) => edits.reword({ id, text: next }, ctx));
		onClose();
	};
	const keys = (event: KeyboardEvent) => {
		if (event.key !== "Enter" && event.key !== "Escape") return;
		if (event.key === "Enter" && event.target !== field.current) return;
		// Not the whole list: this row alone closes.
		event.preventDefault();
		event.stopPropagation();
		if (event.key === "Enter") save();
		else onClose();
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: it only takes the keys of the controls in it
		<div className={styles.editor} onKeyDown={keys}>
			<Input
				aria-label={t("stepText")}
				maxLength={TEXT_MAX}
				onChange={(event) => setDraft(event.target.value)}
				ref={field}
				value={draft}
			/>
			<div className={styles.tools}>
				<IconButton
					aria-label={t("up")}
					disabled={before === undefined}
					focusableWhenDisabled
					onClick={() => before !== undefined && run((ctx) => edits.move({ id, after: before }, ctx))}
				>
					<ArrowUpwardIcon />
				</IconButton>
				<IconButton
					aria-label={t("down")}
					disabled={after === undefined}
					focusableWhenDisabled
					onClick={() => after !== undefined && run((ctx) => edits.move({ id, after }, ctx))}
				>
					<ArrowDownwardIcon />
				</IconButton>
				<IconButton
					aria-label={t("remove")}
					// The row opened under the pointer: the second press of a double click was meant for its words.
					onClick={(event) => event.detail < 2 && run((ctx) => edits.remove({ id }, ctx))}
				>
					<DeleteIcon />
				</IconButton>
				<Button className={styles.save} density="compact" hierarchy="secondary" onClick={save}>
					{t("save")}
				</Button>
			</div>
		</div>
	);
}

function Add({ edits, last }: { readonly edits: NonNullable<Edits>; readonly last: number }) {
	const { t } = useMessages(messages);
	const action = useAction(edits);
	const [draft, setDraft] = useState("");
	const add = async () => {
		const text = draft.trim();
		if (text === "") return;
		setDraft("");
		const reply = await action.overlap((ctx) => edits.add({ text, after: last }, ctx));
		if (reply.kind === "failed") setDraft((now) => (now === "" ? text : now));
	};
	return (
		<form
			className={styles.add}
			onSubmit={(event) => {
				event.preventDefault();
				void add();
			}}
		>
			<Input
				aria-label={t("add")}
				maxLength={TEXT_MAX}
				onChange={(event) => setDraft(event.target.value)}
				placeholder={t("add")}
				value={draft}
			/>
			<IconButton aria-label={t("addNow")} disabled={draft.trim() === ""} type="submit">
				<AddIcon />
			</IconButton>
			<ErrorLine text={action.error} />
		</form>
	);
}

/** The words of a step and, below them, what there is to know: its result, its reason, or why nothing moves. */
function StepWords({ step, activity }: { readonly step: Step; readonly activity: Activity | undefined }) {
	const { t } = useMessages(messages);
	const { state, text, note } = step;
	const isStill = state === "doing" && activity !== "working";
	const words =
		state === "done"
			? t("isDone")
			: state === "todo"
				? t("toDo")
				: state !== "doing"
					? t(state)
					: isStill
						? t(activity ?? "unfinished")
						: t("inProgress");
	// Said only where the mark alone doesn't show it.
	const isShown = isStill || state === "blocked" || state === "skipped";
	const below = !isShown ? note : note === "" ? words : t("why", words, note);
	return (
		<>
			{isShown ? null : <span className={styles.said}>{words}: </span>}
			<span className={styles.text} data-text="">
				{text}
			</span>
			{below === "" ? null : <span className={styles.note}>{below}</span>}
		</>
	);
}

/** The mark. `StepWords` says the same in words. `activity` left out: a list that is over, nothing runs. */
function StepMark({ step, activity }: { readonly step: Step; readonly activity: Activity | undefined }): ReactNode {
	switch (step.state) {
		case "done":
			return <CheckIcon />;
		case "doing":
			return <WorkingMark working={activity === "working"} />;
		case "skipped":
			return <CloseIcon />;
		case "blocked":
			return <ErrorIcon />;
		case "todo":
			return <span className={styles.circle} />;
	}
}

/** The lists before, each behind its first step's words. */
function Earlier({ lists }: { readonly lists: readonly List[] }) {
	const { t } = useMessages(messages);
	return (
		<details className={styles.earlier}>
			<summary>
				<ChevronRightIcon />
				{t("earlier")}
			</summary>
			{lists.map((list) => {
				const { done, total } = progressOf(list);
				return (
					<details key={list.steps[0]!.id}>
						<summary>
							<ChevronRightIcon />
							<span className={styles.cut}>{list.steps[0]!.text}</span>
							<span className={styles.count}>
								{t("count", done, total)} ·{" "}
								{formatTime(epochOf(list.startedAt), { dateStyle: "medium", timeStyle: "short" })}
							</span>
						</summary>
						<ul className={styles.steps}>
							{list.steps.map((step) => (
								<li className={styles.step} data-checklist-step={step.state} key={step.id}>
									<span aria-hidden className={styles.mark}>
										<StepMark activity={undefined} step={step} />
									</span>
									<div className={styles.body}>
										<StepWords activity={undefined} step={step} />
									</div>
								</li>
							))}
						</ul>
					</details>
				);
			})}
		</details>
	);
}
