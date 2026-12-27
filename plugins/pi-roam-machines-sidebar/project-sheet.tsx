// Where a project lives: each machine and folder that counts as this one project, to open, and to put apart where that is
// wrong; and the others, to join one that is the same. Opened from the project's menu, by its id in the address.

import { Button, ButtonLink, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	ComputerIcon,
	ErrorLine,
	PickRow,
	type RouteShape,
	RowList,
	SheetFrame,
	useAction,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { type ModalRouteProps, openModalRoute, useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { apart, type Member, together } from "./joining.ts";
import { useKnown } from "./known.ts";
import { looksNow, useKeepLooks } from "./look-store.ts";
import { beforeApart } from "./looks.ts";
import { messages } from "./messages.ts";
import { web } from "./open.ts";
import { Joined } from "./preferences.ts";
import styles from "./project-sheet.module.css";
import { RemotePlace, type RemoteRoute, remoteRoute } from "./remote-route.ts";

export const ProjectPlaces = web.modalRoute("project");
export const openProject = (id: string) => openModalRoute(ProjectPlaces, [id]);

export const projectRoute: RouteShape<string> = {
	parse: ([id, ...rest]) => (id === undefined || rest.length > 0 ? undefined : { value: id, inner: [] }),
	format: (id) => [id],
};

/** The item in the coding app's menu of a project's row. */
export const PROJECT_PLACES: RailAction = {
	id: web.id("project-places"),
	title: messages.message("projectPlaces"),
	order: 78,
	icon: ComputerIcon,
	appliesTo: (row) =>
		row.kind === "workspace" && row.workspaceKind === Project.name && row.presence.kind === "present",
	run: async (row) => openProject(row.workspace),
};

const NONE = "";

export function ProjectSheet({ route, close }: ModalRouteProps<string>) {
	const { t } = useMessages(messages);
	const { projects } = useKnown();
	const [said, setSaid] = usePreference(Joined);
	const action = useAction();
	const looks = useKeepLooks();
	const group = projects.find((each) => each.some(({ id }) => id === route.value));
	const [first] = group ?? [];
	const others = projects.filter((each) => each !== group);
	const say = (next: typeof said) => void action.run((ctx) => setSaid(next, ctx));
	const putApart = (id: string) => {
		const kept = looksNow();
		// First, so that neither shows without its icon for a moment.
		const next = beforeApart(
			kept,
			(group ?? []).map((each) => each.id),
		);
		if (next !== kept) void looks.keep(next);
		say(apart(said, id));
	};
	return (
		<SheetFrame onClose={close} title={first?.name ?? t("project")}>
			{group === undefined ? (
				<Text>{t("notFound")}</Text>
			) : (
				<div className={styles.sheet}>
					<Text className={styles.quiet}>{t(group.length === 1 ? "oneProject" : "sameProject")}</Text>
					<ul className={styles.places}>
						{group.map((member) => (
							<li className={styles.place} data-project-member={member.id} key={member.id}>
								<Where member={member} />
								<span className={styles.acts}>
									<OpenMember member={member} />
									{group.length === 1 ? null : (
										<Button
											density="compact"
											hierarchy="tertiary"
											onClick={() => putApart(member.id)}
											pending={action.pending}
										>
											{t("putApart")}
										</Button>
									)}
								</span>
							</li>
						))}
					</ul>
					{others.length === 0 ? null : (
						<RowList>
							<PickRow
								data={{ "data-project-join": "" }}
								description={t("joinHint")}
								label={t("join")}
								onPick={(id) => {
									const other = others.find((each) => each[0]!.id === id);
									if (other !== undefined)
										say(
											together(
												said,
												[...group, ...other].map((each) => each.id),
											),
										);
								}}
								options={others.map((each) => ({ value: each[0]!.id, label: each[0]!.name }))}
								placeholder={t("choose")}
								value={NONE}
							/>
						</RowList>
					)}
					<ErrorLine text={action.error ?? looks.error} />
				</div>
			)}
		</SheetFrame>
	);
}

type OfFolder = Member & { readonly folder?: string | undefined };

function Where({ member }: { readonly member: OfFolder }) {
	return member.machine === null ? (
		<OwnWhere project={member.id as WorkspaceId} />
	) : (
		<Named folder={member.folder} machine={member.machine} name={member.name} />
	);
}

/** Where this Pi's own project starts its sessions, as its defaults say. */
function OwnWhere({ project }: { readonly project: WorkspaceId }) {
	const { here } = useKnown();
	const nearest = useNearestDefaults(project);
	const location = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	const machine = location == null ? here : location.kind === "folder" ? location.location.machine : location.machine;
	return <Named folder={location?.kind === "folder" ? location.location.folder : undefined} machine={machine} />;
}

function Named({
	machine,
	folder,
	name,
}: {
	readonly machine: string | undefined;
	readonly folder: string | undefined;
	readonly name?: string;
}) {
	const { machines } = useKnown();
	const { t } = useMessages(messages);
	const at = machine === undefined ? undefined : machines.get(machine);
	return (
		<span className={styles.where}>
			<span>
				{[at?.name ?? t("anotherMachine"), at?.offline === true ? t("offline") : ""].filter(Boolean).join(" · ")}
			</span>
			<span className={styles.quiet}>{folder ?? name}</span>
		</span>
	);
}

function OpenMember({ member }: { readonly member: Member }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = useModalRouteHref();
	const { root } = useKnown();
	if (member.machine !== null && root === undefined) return null;
	const to =
		member.machine === null
			? links.href({ kind: "workspace", workspace: member.id as WorkspaceId })
			: href(
					RemotePlace,
					remoteRoute.format({
						kind: "project",
						root: root!,
						machine: member.machine as RemoteRoute["machine"],
						id: member.id,
					}),
				);
	return (
		<ButtonLink density="compact" hierarchy="tertiary" href={to}>
			{t("open")}
		</ButtonLink>
	);
}
