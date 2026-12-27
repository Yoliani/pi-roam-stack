// What the title bar names while the sidebar is out of view (a phone, a collapsed sidebar): Pi's own title, with the
// project's icon before it where the person gave the project a look.

import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { useLocate, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import type { CodingScreenTitleProps } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, reasonOf, SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLook } from "./look-store.ts";
import { messages } from "./messages.ts";
import styles from "./project-icon.module.css";
import { ProjectIcon } from "./project-icon.tsx";

export function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	const workspace =
		shows.kind === "session" ? shows.session : shows.target.kind === "workspace" ? shows.target.workspace : undefined;
	const located = useLocate(workspace === undefined ? undefined : { kind: "workspace", workspace });
	const path = located.kind === "ready" ? located.path : [];
	const at = path.at(shows.kind === "session" ? -2 : -1);
	const look = useLook(at?.kind === Project.name ? at.workspace : undefined);
	if (at === undefined || look === undefined) return <BuiltIn shows={shows} />;
	return shows.kind === "session" ? (
		<InProject name={path.at(-1)?.name ?? ""} project={at} session={shows.session} />
	) : (
		<Own name={at.name} project={at.workspace} />
	);
}

const ACTIVITY = ["activity"] as const;

/** A session's status before its project's icon; an idle one has none, as in the sidebar. */
function InProject({
	session,
	name,
	project,
}: {
	readonly session: SessionId;
	readonly name: string;
	readonly project: { readonly workspace: WorkspaceId; readonly name: string };
}) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session, ACTIVITY);
	const activity = held.kind === "ready" ? held.held.data.activity : undefined;
	const row = activity && { attention: activity.attention, summary: activity.summary, marks: {} };
	const status = row === undefined ? "idle" : markOf(row);
	return (
		<TitleBarTitle
			icon={
				<>
					{status === "idle" ? null : (
						<span className={styles.mark} data-coding-title-mark={status}>
							{status === "working" ? (
								<span aria-label={t("status_working")} role="img">
									<WorkingMark working />
								</span>
							) : (
								<SessionMark reason={row && reasonOf(row)} status={status} />
							)}
						</span>
					)}
					<ProjectIcon project={project.workspace} />
				</>
			}
			subtitle={project.name}
			title={name}
		/>
	);
}

function Own({ name, project }: { readonly name: string; readonly project: WorkspaceId }) {
	return <TitleBarTitle icon={<ProjectIcon project={project} />} title={name} />;
}
