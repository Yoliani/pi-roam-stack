// The window that snoozes a session: the times on offer, one of the person's own, or only until it needs them. One that
// waits for them now can't be snoozed, and the window says so. Opened from the session's menu, and by a command for the
// session on screen.

import { Button, Field, Input, Text } from "@earendil-works/elanor-react";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Command,
	ErrorLine,
	homePath,
	navigate,
	SheetFrame,
	useCommand,
	useLocate,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, openModalRoute, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { useAsksOf } from "./asked.tsx";
import { SnoozeIcon } from "./icons.tsx";
import { useKnown } from "./known.ts";
import { messages } from "./messages.ts";
import { web } from "./open.ts";
import styles from "./snooze.module.css";
import { answeredOf, choicesAt, type Facts, fieldsOf, formOf, needOf, snoozeOf, timeOf } from "./snooze.ts";
import { isListed, PINNED, useHoldsWriter, useNow, useSnoozeWriter } from "./snooze-store.ts";

export const SnoozeRoute = web.modalRoute("snooze");
export const openSnooze = (session: string) => openModalRoute(SnoozeRoute, [session]);

export const SnoozeCommand: Command = {
	id: web.id("snooze"),
	title: messages.message("snoozeCommand"),
	searchTerms: [messages.message("snoozeSearch")],
	icon: SnoozeIcon,
};

/** The session on screen, by the address. */
export function useShown(): WorkspaceId | undefined {
	const route = useRoute();
	const target = route.kind === "target" || route.kind === "at" ? route.target : undefined;
	return target?.kind === "workspace" ? target.workspace : undefined;
}

/** For the page's life: what writes the snoozes, and the command. */
export function SnoozeHold() {
	useHoldsWriter();
	const shown = useShown();
	const at = useLocate(shown === undefined ? undefined : { kind: "workspace", workspace: shown });
	const isSession = at.kind === "ready" && at.path.at(-1)?.kind === SessionWorkspace.name;
	// After the command menu has closed: the window takes its own step in the page's history.
	useCommand(
		SnoozeCommand,
		shown !== undefined && isSession ? () => void setTimeout(() => openSnooze(shown)) : undefined,
	);
	return null;
}

const CHILDREN = ["children"] as const;

export function SnoozeSheet({ route, close }: ModalRouteProps<string>) {
	const { t } = useMessages(messages);
	// Cast: the address names a workspace, or nothing that is there.
	const workspace = route.value as WorkspaceId;
	const located = useLocate({ kind: "workspace", workspace });
	const path = located.kind === "ready" ? located.path : [];
	const parent = path.at(-2)?.workspace;
	const above = useWorkspace(parent, CHILDREN);
	const row =
		above.kind === "ready"
			? above.held.data.children.rows.find((each) => each.workspace === workspace)?.presence
			: undefined;
	const isLoading = located.kind === "loading" || (parent !== undefined && above.kind === "loading");
	const name = path.at(-1)?.name;
	return (
		<SheetFrame onClose={close} title={name === undefined ? t("snooze") : t("snoozeOf", name)}>
			{row?.kind === "present" && path.at(-1)?.kind === SessionWorkspace.name ? (
				<Times close={close} parent={parent} row={row} session={sessionOf(workspace)} />
			) : isLoading ? null : (
				<Text>{t("notSnoozable")}</Text>
			)}
		</SheetFrame>
	);
}

function Times({
	session,
	parent,
	row,
	close,
}: {
	readonly session: SessionId;
	readonly parent: string | undefined;
	readonly row: Facts & { readonly touchedAt: number };
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const now = useNow();
	const asks = useAsksOf(session);
	const { root } = useKnown();
	const shown = useShown();
	const writes = useSnoozeWriter();
	const [own, setOwn] = useState(() => fieldsOf(choicesAt(Date.now()).find(({ id }) => id === "tomorrow")!.until));
	const [error, setError] = useState<string>();
	const [pending, setPending] = useState(false);
	const need = needOf(row, asks === true);
	const why = !isListed(parent, row.marks)
		? row.marks[PINNED] === true
			? t("pinnedStays")
			: t("crewStays")
		: need !== undefined
			? t(need === "asks" ? "asksStays" : "failedStays")
			: asks === undefined
				? t("asksUnknown")
				: undefined;
	if (why !== undefined) return <Text data-snooze-refused="">{why}</Text>;
	const snooze = snoozeOf(row, asks, now);
	const keep = async (terms: Parameters<NonNullable<typeof writes>>[1], isGone: boolean) => {
		if (writes === undefined) return;
		setPending(true);
		const failed = await writes(session, terms);
		setPending(false);
		setError(failed);
		if (failed !== undefined) return;
		close();
		// It left the list: the start screen takes its place, and whoever opens it again wants it back.
		if (isGone && shown === (session as string) && root !== undefined)
			setTimeout(() => navigate(homePath(["~new", root], CodingApp)));
	};
	const until = (time: number) =>
		void keep({ kind: "until", at: Date.now(), until: time, answered: answeredOf(row) }, true);
	const typed = timeOf(own.day, own.time, now);
	const words = (time: number) => t("time", time, formOf(time, now));
	return (
		<div className={styles.sheet}>
			{snooze.kind === "snoozed" ? (
				<div className={styles.now}>
					<Text>
						{snooze.until === 0 ? t("untilNeeded") : t("until", snooze.until, formOf(snooze.until, now))}
					</Text>
					<Button
						data-snooze-end=""
						hierarchy="secondary"
						onClick={() => void keep({ kind: "back", why: "hand" }, false)}
						pending={pending}
					>
						{t("bringBack")}
					</Button>
				</div>
			) : null}
			<Text className={styles.quiet}>{t("snoozeHint")}</Text>
			<div className={styles.choices}>
				{choicesAt(now).map(({ id, until: time }) => (
					<Button
						className={styles.choice}
						data-snooze-choice={id}
						disabled={writes === undefined || pending}
						hierarchy="tertiary"
						key={id}
						onClick={() => until(time)}
					>
						<span>{t("snoozeChoice", id)}</span>
						{time === 0 ? null : <span className={styles.when}>{words(time)}</span>}
					</Button>
				))}
			</div>
			<form
				className={styles.own}
				onSubmit={(event) => {
					event.preventDefault();
					const time = timeOf(own.day, own.time, Date.now());
					if (time !== undefined) until(time);
				}}
			>
				<Clocked label={t("day")} onChange={(day) => setOwn({ ...own, day })} type="date" value={own.day} />
				<Clocked label={t("hour")} onChange={(time) => setOwn({ ...own, time })} type="time" value={own.time} />
				<Button
					data-snooze-own=""
					disabled={writes === undefined || typed === undefined}
					hierarchy="secondary"
					pending={pending}
					type="submit"
				>
					{t("snooze")}
				</Button>
			</form>
			{typed === undefined ? <Text className={styles.quiet}>{t("timePassed")}</Text> : null}
			<ErrorLine text={error} />
		</div>
	);
}

function Clocked({
	label,
	type,
	value,
	onChange,
}: {
	readonly label: string;
	readonly type: "date" | "time";
	readonly value: string;
	readonly onChange: (value: string) => void;
}) {
	return (
		<Field.Root className={styles.field}>
			<Field.Label>{label}</Field.Label>
			<Input
				onValueChange={(next: string) => onChange(next)}
				render={(props) => <input {...props} type={type} />}
				value={value}
			/>
		</Field.Root>
	);
}
