// The "+" of a project that lives in several places: which machine and folder, the one used last first. A session is
// made in the Pi of the machine it works on, so a pick on another opens that Pi's start screen in the project.

import { IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	AddIcon,
	ComputerIcon,
	Menu,
	navigate,
	useMessages,
	usePageSlot,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import type { Member } from "./joining.ts";
import { useKnown } from "./known.ts";
import styles from "./machines.module.css";
import type { NewInProject } from "./machines-section.tsx";
import { messages } from "./messages.ts";
import { LastPlace } from "./open.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";

type Of = Member & { readonly folder?: string | undefined };

export function NewIn({
	group,
	onNew,
	root,
}: {
	readonly group: readonly Of[];
	readonly onNew: NewInProject;
	readonly root: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const { id, name } = group[0]!;
	const [last, setLast] = usePageSlot(LastPlace, id);
	const members = [...group].sort((a, b) => Number(b.id === last) - Number(a.id === last));
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("newIn", name)}
						className={styles.action}
						data-place-new={id}
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				<AddIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						{members.map((member) =>
							member.machine === null ? (
								<Here key={member.id} member={member} onNew={onNew} onPick={() => setLast(member.id)} />
							) : (
								<There key={member.id} member={member} onPick={() => setLast(member.id)} root={root} />
							),
						)}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

const NO_READ = [] as const;

function Here({
	member,
	onNew,
	onPick,
}: {
	readonly member: Of;
	readonly onNew: NewInProject;
	readonly onPick: () => void;
}) {
	const { here } = useKnown();
	const place = member.id as WorkspaceId;
	const hold = useWorkspace(place, NO_READ);
	const make = hold.kind === "ready" ? hold.held.can.make : undefined;
	const nearest = useNearestDefaults(place);
	const location = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	const machine = location == null ? here : location.kind === "folder" ? location.location.machine : location.machine;
	return (
		<Item
			folder={location?.kind === "folder" ? location.location.folder : undefined}
			id={member.id}
			machine={machine}
			onClick={
				make === undefined || nearest.kind !== "ready"
					? undefined
					: () => {
							onPick();
							onNew(member.name, nearest, make);
						}
			}
		/>
	);
}

function There({
	member,
	root,
	onPick,
}: {
	readonly member: Of;
	readonly root: WorkspaceId;
	readonly onPick: () => void;
}) {
	const href = useModalRouteHref();
	const machine = member.machine as MachineId;
	return (
		<Item
			folder={member.folder}
			id={member.id}
			machine={machine}
			onClick={() => {
				onPick();
				// After the menu has closed: it takes its own step in the page's history.
				setTimeout(() =>
					navigate(href(RemotePlace, remoteRoute.format({ kind: "project", root, machine, id: member.id }))),
				);
			}}
		/>
	);
}

function Item({
	id,
	machine,
	folder,
	onClick,
}: {
	readonly id: string;
	readonly machine: string | undefined;
	readonly folder: string | undefined;
	readonly onClick: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { machines } = useKnown();
	const at = machine === undefined ? undefined : machines.get(machine);
	return (
		<Menu.Item
			closeOnClick
			data-new-in={id}
			disabled={onClick === undefined || at?.offline === true}
			icon={<ComputerIcon />}
			onClick={onClick}
		>
			<span className={styles.choice}>
				<span>
					{[at?.name ?? t("anotherMachine"), at?.offline === true ? t("offline") : ""].filter(Boolean).join(" · ")}
				</span>
				{folder === undefined ? null : <span className={styles.choiceFolder}>{folder}</span>}
			</span>
		</Menu.Item>
	);
}
