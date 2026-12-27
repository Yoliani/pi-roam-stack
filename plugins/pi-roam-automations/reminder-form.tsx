// The form of a reminder, new or changed: what, and when. A ready time is worked out as the reminder is saved, so "in 1
// hour" is an hour from then.

import { Button, Field, Heading, Input } from "@earendil-works/elanor-react";
import { ConfirmPopover, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import styles from "./automations.module.css";
import { Clocked, DAYS, type Day, DayPicker, Ways, ZoneField } from "./form.tsx";
import { hidesIn } from "./hidden.ts";
import { messages } from "./messages.ts";
import { ownZone, type ReminderCalls } from "./on-page.ts";
import { type ReminderRow, TEXT_MAX } from "./reminder.ts";
import { FromSession, ReminderText } from "./reminder-list.tsx";
import type { ReminderWhen } from "./when.ts";

const HOUR = 60 * 60_000;
const MINUTE = 60_000;

type Ready = "hour" | "evening" | "tomorrow" | "monday";

/** The ready times at `now`, in this browser's zone, each once: the evening until it is near, Monday unless tomorrow. */
export function readyTimes(now: number): readonly (readonly [Ready, number])[] {
	const today = new Date(now);
	const at = (days: number, hour: number) =>
		new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, hour).getTime();
	const toMonday = (8 - today.getDay()) % 7 || 7;
	// Never sooner than an hour: a clock's time has no seconds.
	const times: [Ready, number][] = [["hour", Math.ceil((now + HOUR) / MINUTE) * MINUTE]];
	if (today.getHours() < 18) times.push(["evening", at(0, 19)]);
	times.push(["tomorrow", at(1, 9)]);
	if (toMonday > 1) times.push(["monday", at(toMonday, 9)]);
	return times;
}

const two = (part: number) => String(part).padStart(2, "0");
/** `at` as this browser's clock and calendar say it. */
function wallOf(at: number): { readonly day: string; readonly time: string } {
	const date = new Date(at);
	return {
		day: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
		time: `${two(date.getHours())}:${two(date.getMinutes())}`,
	};
}

type Typed = {
	readonly kind: ReminderWhen["kind"];
	/** A ready time, or `undefined`: `day` and `time` as typed, in `onceZone`. */
	readonly ready: Ready | undefined;
	readonly day: string;
	readonly time: string;
	readonly onceZone: string;
	readonly clockTime: string;
	readonly days: readonly Day[];
	readonly zone: string;
};

function typedOf(when: ReminderWhen | undefined): Typed {
	const first: Typed = {
		kind: "once",
		ready: when === undefined ? "tomorrow" : undefined,
		day: "",
		time: "",
		onceZone: ownZone(),
		clockTime: "09:00",
		days: DAYS.slice(0, 5),
		zone: ownZone(),
	};
	if (when === undefined) return first;
	if (when.kind === "once") return { ...first, day: when.day, time: when.time, onceZone: when.zone };
	return { ...first, kind: "clock", ready: "tomorrow", clockTime: when.time, days: when.days, zone: when.zone };
}

/** The day and time of `typed`'s single time, as its fields show them at `now`. */
const onceOf = ({ ready, day, time }: Typed, now: number) => {
	const at = readyTimes(now).find(([key]) => key === ready)?.[1];
	return at === undefined ? { day, time } : wallOf(at);
};

/** `typed` as when it comes, or what is missing. */
function whenOf(typed: Typed, now: number): ReminderWhen | "day" | "time" | "days" {
	if (typed.kind === "clock") {
		const { clockTime: time, days, zone } = typed;
		if (!/^\d\d:\d\d$/.test(time)) return "time";
		return days.length === 0 ? "days" : { kind: "clock", time, days: [...days], zone: zone.trim() };
	}
	const { day, time } = onceOf(typed, now);
	if (day === "") return "day";
	return /^\d\d:\d\d$/.test(time) ? { kind: "once", day, time, zone: typed.onceZone } : "time";
}

export function ReminderForm({
	calls,
	row,
	onEnd,
}: {
	readonly calls: ReminderCalls;
	/** The one changed; left out: a new one. */
	readonly row?: ReminderRow | undefined;
	readonly onEnd: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(calls);
	const [text, setText] = useState(row?.text ?? "");
	const [typed, setTyped] = useState(() => typedOf(row?.when));
	const [tried, setTried] = useState(false);
	const field = useRef<HTMLInputElement>(null);
	// Its person pressed for a new one: they write next.
	useEffect(() => {
		if (row === undefined) field.current?.focus();
	}, [row]);
	const now = Date.now();
	const when = whenOf(typed, now);
	const missing = text.trim() === "" ? "text" : typeof when === "string" ? when : undefined;
	const save = () => {
		setTried(true);
		if (missing !== undefined || typeof when === "string") return;
		void action.run(async (ctx) => {
			if (row === undefined) await calls.make({ draft: { text, when } }, ctx);
			else await calls.change({ reminder: row.reminder, when, ...(text === row.text ? {} : { text }) }, ctx);
			onEnd();
		});
	};
	const set = (more: Partial<Typed>) => setTyped({ ...typed, ...more });
	const once = onceOf(typed, now);
	const labels: Record<Ready, (at: number) => string> = {
		hour: () => t("inAnHour"),
		evening: () => t("thisEvening"),
		tomorrow: (at) => t("tomorrowAt", at),
		monday: (at) => t("mondayAt", at),
	};
	return (
		<form
			className={styles.form}
			data-reminder-form=""
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<Heading level={1} size={4}>
				{t(row === undefined ? "addReminder" : "editReminder")}
			</Heading>
			<Field.Root className={styles.field}>
				<Field.Label>{t("remindOf")}</Field.Label>
				<Input
					autoComplete="off"
					maxLength={TEXT_MAX}
					onValueChange={(value: string) => setText(value)}
					ref={field}
					value={text}
				/>
				<Field.Description>{t("remindHint")}</Field.Description>
			</Field.Root>
			{row === undefined || row.from === null ? null : (
				<div className={styles.origin}>
					{hidesIn(row.text) === 0 ? null : (
						<span className={styles.task}>
							<ReminderText row={row} />
						</span>
					)}
					<FromSession from={row.from} />
				</div>
			)}
			<Ways
				label={t("when")}
				onPick={(kind) => set({ kind })}
				value={typed.kind}
				ways={[
					["once", t("whenOnce")],
					["clock", t("repeats")],
				]}
			>
				{typed.kind === "once" ? (
					<>
						<fieldset aria-label={t("readyTimes")} className={styles.days}>
							{readyTimes(now).map(([key, at]) => (
								<button
									aria-pressed={typed.ready === key}
									className={styles.day}
									data-reminder-ready={key}
									key={key}
									onClick={() => set({ ready: key, onceZone: ownZone() })}
									type="button"
								>
									{labels[key](at)}
								</button>
							))}
						</fieldset>
						<div className={styles.fields}>
							<Clocked
								label={t("day")}
								onChange={(day) => set({ ...once, day, ready: undefined })}
								type="date"
								value={once.day}
							/>
							<Clocked
								label={t("time")}
								onChange={(time) => set({ ...once, time: time.slice(0, 5), ready: undefined })}
								type="time"
								value={once.time}
							/>
							{typed.onceZone === ownZone() ? null : (
								<ZoneField onChange={(onceZone) => set({ onceZone })} value={typed.onceZone} />
							)}
						</div>
					</>
				) : (
					<>
						<DayPicker days={typed.days} onChange={(days) => set({ days })} />
						<div className={styles.fields}>
							<Clocked
								label={t("time")}
								onChange={(time) => set({ clockTime: time.slice(0, 5) })}
								type="time"
								value={typed.clockTime}
							/>
							<ZoneField onChange={(zone) => set({ zone })} value={typed.zone} />
						</div>
					</>
				)}
			</Ways>
			<ErrorLine text={tried && missing !== undefined ? t("missing", missing) : action.error} />
			<div className={styles.acts}>
				<Button data-reminder-save="" hierarchy="primary" pending={action.pending} type="submit">
					{t(row === undefined ? "setReminder" : "save")}
				</Button>
				<Button hierarchy="tertiary" onClick={onEnd}>
					{t("cancel")}
				</Button>
				{row === undefined ? null : (
					<ConfirmPopover
						act={t("remove")}
						onConfirm={async (ctx) => {
							await calls.remove({ reminder: row.reminder }, ctx);
							onEnd();
						}}
						text={t("removeReminderText")}
						title={t("removeTitle", row.text)}
						trigger={<Button hierarchy="tertiary">{t("remove")}</Button>}
					/>
				)}
			</div>
		</form>
	);
}
