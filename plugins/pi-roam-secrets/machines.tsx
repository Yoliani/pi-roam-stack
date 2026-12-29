// The machines on the page of a key or a login that agents may use: the owner's own, but This device, each allowed by
// itself. One allowed that isn't in the Pi's list (a project's own machine, or one that is gone) is listed too, so that
// it can be taken back.

import { Text } from "@earendil-works/elanor-react";
import { type Context, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { type MachineId, Machines as MachinesOf, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	ErrorLine,
	RowList,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
	useTargetNames,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import type { Saved } from "./own.ts";
import styles from "./secrets.module.css";

const INFO = ["info"] as const;
const MACHINES = ["machines"] as const;

/** The machines a page can name: `rows` is all there are once it is `ready`; else none can be listed, or not yet. */
export type MachineList = {
	readonly kind: "loading" | "failed" | "ready";
	readonly rows: readonly { readonly machine: MachineId; readonly name: string }[];
};
const NONE: MachineList["rows"] = [];

/** The owner's machines but This device. */
export function useMachineList(): MachineList {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const workspace = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const machines = useHeld(MachinesOf, workspace === undefined ? undefined : { workspace }, MACHINES);
	const device = useThings(workspace ?? PI_WORKSPACE, { kind: ThisDevice });
	const holds = [pi, ...(workspace === undefined ? [] : [machines, device])];
	if (holds.some(({ kind }) => kind === "failed" || kind === "unavailable")) return { kind: "failed", rows: NONE };
	if (machines.kind !== "ready" || device.kind !== "ready") return { kind: "loading", rows: NONE };
	const here = new Set<string>(device.rows.map(({ thing }) => thing));
	return { kind: "ready", rows: machines.held.data.machines.rows.filter(({ machine }) => !here.has(machine)) };
}

/**
 * The machines, those allowed first: each of these is there from the start, by its id if it has no name yet, so that it
 * can be taken back whatever else is missing.
 */
export function Machines({
	list,
	machines: allowed,
	note,
	mayWiden,
	onAllow,
}: {
	readonly list: MachineList;
	/** Those allowed now. */
	readonly machines: readonly MachineId[];
	/** What an allowed machine may do. */
	readonly note: string;
	/** Whether one more can be allowed: all that touches is on the page. */
	readonly mayWiden: boolean;
	/** `null`: taken back, which nothing stops. */
	readonly onAllow: (machine: MachineId, on: boolean, ctx: Context) => Promise<Saved | null>;
}) {
	const { t } = useMessages(messages);
	const names = useTargetNames({ things: allowed });
	const nameOf = (machine: MachineId) =>
		list.rows.find((each) => each.machine === machine)?.name ??
		names.things.get(machine)?.name ??
		`${t(list.kind === "ready" ? "machineGone" : "anotherMachine")} (${machine})`;
	const all = [...allowed, ...list.rows.map(({ machine }) => machine).filter((each) => !allowed.includes(each))];
	return (
		<section aria-label={t("machines")} className={styles.where} data-secrets-machines="">
			<h3 className={styles.label}>{t("machines")}</h3>
			<Text className={styles.muted}>
				{list.kind === "failed"
					? t("machinesUnread")
					: all.length > 0
						? note
						: list.kind === "ready"
							? t("machinesNone")
							: "\u00a0"}
			</Text>
			{all.length === 0 ? null : (
				<RowList>
					{all.map((machine) => (
						<Allowed
							key={machine}
							mayWiden={mayWiden}
							name={nameOf(machine)}
							on={allowed.includes(machine)}
							onAllow={(on, ctx) => onAllow(machine, on, ctx)}
						/>
					))}
				</RowList>
			)}
		</section>
	);
}

function Allowed({
	mayWiden,
	name,
	on,
	onAllow,
}: {
	readonly mayWiden: boolean;
	readonly name: string;
	readonly on: boolean;
	readonly onAllow: (on: boolean, ctx: Context) => Promise<Saved | null>;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [changed, setChanged] = useState(false);
	const error = changed ? t("keyChanged") : action.error;
	return (
		<>
			<SwitchRow
				checked={on}
				data={{ "data-secrets-machine-allowed": name }}
				disabled={action.pending || (!on && !mayWiden)}
				label={name}
				onChange={async (next) => {
					setChanged(false);
					const done = await action.run((ctx) => onAllow(next, ctx));
					if (done.kind === "done" && done.value?.kind === "changed") setChanged(true);
				}}
			/>
			{error === undefined ? null : (
				<li>
					<ErrorLine text={error} />
				</li>
			)}
		</>
	);
}
