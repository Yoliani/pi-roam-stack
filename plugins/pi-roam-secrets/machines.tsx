// The machines on a key's page: the owner's own, but This device, each allowed by itself. One allowed that isn't in the
// Pi's list (a project's own machine, or one that is gone) is listed too, so that it can be taken back.

import { Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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
import type { HeldKeys } from "./key-list.tsx";
import { messages } from "./messages.ts";
import type { KeyRow } from "./own.ts";
import styles from "./secrets.module.css";

const INFO = ["info"] as const;

type Props = { readonly held: HeldKeys; readonly row: KeyRow };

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

function List({ held, row, pi }: Props & { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const machines = useMachines(pi);
	const device = useThings(pi, { kind: ThisDevice });
	const names = useTargetNames({ things: row.machines });
	if (machines.kind !== "ready" || device.kind !== "ready") return <Text className={styles.muted}>{"\u00a0"}</Text>;
	const here = new Set<string>(device.rows.map(({ thing }) => thing));
	const own = machines.rows.filter(({ machine }) => !here.has(machine));
	const more = row.machines
		.filter((machine) => !own.some((each) => each.machine === machine))
		.map((machine) => ({ machine, name: names.things.get(machine)?.name ?? t("machineGone") }));
	const all = [...own, ...more];
	return (
		<>
			<Text className={styles.muted}>{t(all.length === 0 ? "machinesNone" : "machinesNote")}</Text>
			{all.length === 0 ? null : (
				<RowList>
					{all.map(({ machine, name }) => (
						<Allowed held={held} key={machine} machine={machine} name={name} row={row} />
					))}
				</RowList>
			)}
		</>
	);
}

function Allowed({ held, row, machine, name }: Props & { readonly machine: MachineId; readonly name: string }) {
	const action = useAction(held);
	return (
		<>
			<SwitchRow
				checked={row.machines.includes(machine)}
				data={{ "data-secrets-machine-allowed": name }}
				disabled={action.pending}
				label={name}
				onChange={(on) => {
					const at = { key: row.key, machine };
					void action.run(async (ctx) => {
						if (on) await held.plain.extend(at, ctx);
						else await held.plain.dropMachine(at, ctx);
					});
				}}
			/>
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}
