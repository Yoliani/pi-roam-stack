// The machines on the page of a key or a login that agents may use: the owner's own, but This device, each allowed by
// itself. One allowed that isn't in the Pi's list (a project's own machine, or one that is gone) is listed too, so that
// it can be taken back.

import { Text } from "@earendil-works/elanor-react";
import { type Context, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	ErrorLine,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	useTargetNames,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useState } from "react";
import { messages } from "./messages.ts";
import type { Saved } from "./own.ts";
import styles from "./secrets.module.css";

const INFO = ["info"] as const;

type Props = {
	/** Those allowed now. */
	readonly machines: readonly MachineId[];
	/** What an allowed machine may do. */
	readonly note: string;
	/** `null`: taken back, which nothing stops. */
	readonly onAllow: (machine: MachineId, on: boolean, ctx: Context) => Promise<Saved | null>;
};

export function Machines(props: Props) {
	const { t } = useMessages(messages);
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	return (
		<section aria-label={t("machines")} className={styles.where} data-secrets-machines="">
			<h3 className={styles.label}>{t("machines")}</h3>
			{pi.kind === "ready" ? <List {...props} pi={pi.held.data.info.workspace} /> : null}
		</section>
	);
}

function List({ machines: allowed, note, onAllow, pi }: Props & { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const machines = useMachines(pi);
	const device = useThings(pi, { kind: ThisDevice });
	const names = useTargetNames({ things: allowed });
	if (machines.kind !== "ready" || device.kind !== "ready") return <Text className={styles.muted}>{"\u00a0"}</Text>;
	const here = new Set<string>(device.rows.map(({ thing }) => thing));
	const own = machines.rows.filter(({ machine }) => !here.has(machine));
	const more = allowed
		.filter((machine) => !own.some((each) => each.machine === machine))
		.map((machine) => ({ machine, name: names.things.get(machine)?.name ?? t("machineGone") }));
	const all = [...own, ...more];
	return (
		<>
			<Text className={styles.muted}>{all.length === 0 ? t("machinesNone") : note}</Text>
			{all.length === 0 ? null : (
				<RowList>
					{all.map(({ machine, name }) => (
						<Allowed
							key={machine}
							name={name}
							on={allowed.includes(machine)}
							onAllow={(on, ctx) => onAllow(machine, on, ctx)}
						/>
					))}
				</RowList>
			)}
		</>
	);
}

function Allowed({
	name,
	on,
	onAllow,
}: {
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
				disabled={action.pending}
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
