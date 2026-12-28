// What a person reads before they say yes to an automation, and on its page after: its task to the last character, and
// the place, machine, folder and model it runs with.

import { Button } from "@earendil-works/elanor-react";
import { formatNumber, PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useMessages, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useId, useState } from "react";
import styles from "./automations.module.css";
import { hidesIn, partsOf, plainly } from "./hidden.ts";
import { messages } from "./messages.ts";
import type { Command, Target } from "./own.ts";

/** A longer task shows its start, with its length and the rest a press away. */
const CHARS = 700;
const LINES = 14;

/** `text` with its hidden characters marked. */
export function Marked({ text }: { readonly text: string }) {
	return partsOf(text).map(({ kind, text: part, at }) =>
		kind === "hidden" ? (
			<mark className={styles.hidden} data-automation-hidden={part} key={at}>
				{part}
			</mark>
		) : (
			<span key={at}>{part}</span>
		),
	);
}

export function TaskText({ task }: { readonly task: string }) {
	const { t } = useMessages(messages);
	const id = useId();
	const [open, setOpen] = useState(false);
	const start = task.slice(0, CHARS).split("\n").slice(0, LINES).join("\n");
	const long = start.length < task.length;
	const hidden = hidesIn(task);
	return (
		<>
			{hidden === 0 ? null : (
				<span className={styles.why} data-automation-hides={hidden}>
					{t("hides", hidden)}
				</span>
			)}
			<span className={styles.task} data-automation-task={long && !open ? "start" : "all"} id={id}>
				<Marked text={long && !open ? `${start}…` : task} />
			</span>
			{long ? (
				<Button
					aria-controls={id}
					aria-expanded={open}
					className={styles.back}
					density="compact"
					hierarchy="secondary"
					onClick={() => setOpen(!open)}
				>
					{open ? t("lessTask") : t("wholeTask", formatNumber(task.length))}
				</Button>
			) : null}
		</>
	);
}

/** The place `target`'s machines are seen through: that of its new sessions, or the session it wakes. */
export const placeAt = (target: Target | undefined): WorkspaceId =>
	target === undefined
		? PI_WORKSPACE
		: // Cast: a session is a workspace, by the same id.
			target.kind === "new"
			? target.place
			: (target.session as string as WorkspaceId);

/** A command to its last character, the folder and machine it runs in, and when it starts the agent. */
export function CommandText({ command, target }: { readonly command: Command; readonly target: Target }) {
	const { t } = useMessages(messages);
	const { line, location, seconds, text, wakes } = command;
	// Cast: a machine is a thing.
	const machine = location.machine as ThingId;
	const names = useTargetNames({ things: [machine], at: placeAt(target) });
	const on = names.things.get(machine)?.name ?? t("unknownMachine");
	return (
		<>
			<code className={styles.command} data-automation-command="">
				<Marked text={line} />
			</code>
			<span className={styles.quiet}>{names.loading ? "" : t("inFolder", plainly(location.folder), on)}</span>
			<span className={styles.quiet}>
				{t("startsWhen", wakes, plainly(text))} · {t("limit")} {t("seconds", seconds)}
			</span>
		</>
	);
}

type NewTarget = Extract<Target, { kind: "new" }>;

const machineIn = (location: NewTarget["location"] | undefined): ThingId | undefined =>
	location === undefined || location === null
		? undefined
		: location.kind === "folder"
			? location.location.machine
			: location.machine;

/**
 * Whether the page has all that `WorksIn` and `RunsOn` say of `target`, and why it hasn't; `at`: its place, or the
 * session it wakes.
 */
export function useTold(target: Target, at: WorkspaceId): { readonly told: boolean; readonly error?: string } {
	const isNew = target.kind === "new";
	const usual = useNearestDefaults(at);
	const models = useSessionModels(at, "new");
	const location = isNew
		? (target.location ?? (usual.kind === "ready" ? usual.defaults?.location : undefined))
		: undefined;
	const machine = machineIn(location);
	const names = useTargetNames({ workspaces: [at], things: machine === undefined ? [] : [machine], at });
	if (!isNew) return { told: !names.loading };
	if (usual.kind === "failed" || models.kind === "failed")
		return {
			told: false,
			error: usual.kind === "failed" ? usual.error : models.kind === "failed" ? models.error : "",
		};
	return { told: usual.kind === "ready" && models.kind === "ready" && !names.loading };
}

/** The machine and folder of a new session in `target`: what it says, else what its place says now. */
export function WorksIn({ target }: { readonly target: NewTarget }) {
	const { t } = useMessages(messages);
	const usual = useNearestDefaults(target.place);
	const own = target.location !== null;
	const location = target.location ?? (usual.kind === "ready" ? (usual.defaults?.location ?? null) : undefined);
	const machine = machineIn(location);
	const names = useTargetNames({ things: machine === undefined ? [] : [machine], at: target.place });
	if (location === undefined || names.loading) return null;
	const on = machine === undefined ? t("thisDevice") : (names.things.get(machine)?.name ?? t("unknownMachine"));
	return (
		<>
			<span data-automation-works-in="">
				{location?.kind === "folder" ? t("inFolder", plainly(location.location.folder), on) : t("inScratch", on)}
			</span>
			{own ? null : <span className={styles.quiet}>{t("placeDefault")}</span>}
		</>
	);
}

/** The model of a new session in `target`, its provider and how much it thinks. */
export function RunsOn({ target }: { readonly target: NewTarget }) {
	const { t } = useMessages(messages);
	const usual = useNearestDefaults(target.place);
	const models = useSessionModels(target.place, "new");
	const model = target.model ?? (usual.kind === "ready" ? (usual.defaults?.model ?? null) : undefined);
	if (model === undefined || models.kind === "loading") return null;
	if (model === null) return t("noModel");
	const provider = models.kind === "ready" ? models.rows.find((row) => row.provider === model.provider) : undefined;
	const offered = provider?.models.some((each) => each.model === model.model) === true;
	return (
		<>
			<span data-automation-runs-on="">
				{t("onModel", plainly(model.model), provider?.name ?? t("unknownProvider"), model.thinking)}
			</span>
			{offered ? null : <span className={styles.why}>{t("notOffered")}</span>}
			{target.model === null ? <span className={styles.quiet}>{t("placeDefault")}</span> : null}
		</>
	);
}
