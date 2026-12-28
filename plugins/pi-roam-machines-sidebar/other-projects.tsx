// The other machines' projects in New's own choice of a project ("Work on …"), below this Pi's: each by its name and
// its machine's, found by the words typed there. A pick opens that Pi's start screen in the project, as a session is made
// in the Pi of the machine it works on.
//
// Pi has no registry for that choice, but the titled group it draws its places in is a component plugins may replace
// (`CommandGroup`). It is wrapped, not drawn again, and known by its title in the coding plugin's public catalog: should
// Pi name it otherwise, the type check says so, and the page simply has this Pi's own projects.

import { type MessageData, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as codingMessages } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { FolderIcon, navigate, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { Children, type ComponentType, cloneElement, isValidElement, type ReactNode, use } from "react";
import { useKnown } from "./known.ts";
import { messages } from "./messages.ts";
import { type Nest, placeNames } from "./nesting.ts";
import { useThisDevice } from "./new-elsewhere.tsx";
import { iconOf } from "./project-icon.tsx";
import { Elsewhere } from "./remote-host.tsx";
import { otherPis, Reads, useRemoteLists } from "./remote-list.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";

export type GroupProps = { readonly title: MessageData; readonly children: ReactNode };

/** The title of the places a new session can be made in. */
const PLACES = codingMessages.message("whereTitle");

export function groupOver(BuiltIn: ComponentType<GroupProps>) {
	return function CommandGroupWithMachines(props: GroupProps) {
		const { nest } = useKnown();
		const isPlaces = props.title.namespace === PLACES.namespace && props.title.key === PLACES.key;
		return isPlaces ? (
			<>
				<BuiltIn {...props}>{withProjects(props.children, nest)}</BuiltIn>
				<OtherProjects Group={BuiltIn} />
			</>
		) : (
			<BuiltIn {...props} />
		);
	};
}

/**
 * Pi's own choices with their projects' icons and places. Its list keys each by the place's id, which is all that says whose it is:
 * should that change, they have the folder. The chosen one keeps its check mark. The hint says what a project is inside.
 */
function withProjects(children: ReactNode, nest: Nest): ReactNode {
	return Children.map(children, (child) => {
		if (!isValidElement<{ readonly icon?: ComponentType; readonly hint?: string }>(child) || child.key === null)
			return child;
		// React's own way with a key from a list within a list: ".$<key>".
		const project = child.key.replace(/^.*\$/, "");
		const hint = placeNames(nest, project);
		return cloneElement(child, {
			...(child.props.icon === FolderIcon ? { icon: iconOf(project) } : {}),
			...(hint === "" ? {} : { hint }),
		});
	});
}

const INFO = ["info"] as const;

function OtherProjects({ Group }: { readonly Group: ComponentType<GroupProps> }) {
	// In another Pi's own start screen the choice is that Pi's.
	const elsewhere = use(Elsewhere) !== undefined;
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const root = pi.kind === "ready" && pi.held.data.info.present ? pi.held.data.info.workspace : undefined;
	return elsewhere || root === undefined ? null : <Projects Group={Group} root={root} />;
}

function Projects({ Group, root }: { readonly Group: ComponentType<GroupProps>; readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const query = useCommandMenuQuery();
	const { nest } = useKnown();
	const here = useThisDevice(root);
	const machines = useMachines(root);
	const lists = useRemoteLists();
	const rows = here === undefined || machines.kind !== "ready" ? [] : machines.rows;
	const found = otherPis(rows, here, lists, [root])
		.flatMap(({ machine, name, offline, answer }) =>
			answer.projects.map((project) => {
				const title = `${project.name} · ${name}`;
				const why = offline ? t("offline") : answer.server === undefined ? t("notSignedIn") : undefined;
				const above = placeNames(nest, project.id);
				const score = Math.max(rankLabel(query, title), above === "" ? 0 : rankLabel(query, `${above} › ${title}`));
				const hint = [above, why ?? project.folder].filter(Boolean).join(" · ");
				return { machine, project, title, why, hint, score };
			}),
		)
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
	const open = (machine: MachineId, id: string) =>
		// After the menu has closed: it takes its own step in the page's history.
		void setTimeout(() => navigate(href(RemotePlace, remoteRoute.format({ kind: "project", root, machine, id }))));
	return (
		<>
			{rows.map(({ machine }) => (machine === here ? null : <Reads key={machine} machine={machine} root={root} />))}
			{found.length === 0 ? null : (
				<Group title={messages.message("onOtherMachines")}>
					{found.map(({ machine, project, title, why, hint }) => (
						<CommandItem
							disabled={why !== undefined}
							hint={hint}
							icon={iconOf(project.id)}
							key={project.id}
							onPick={() => open(machine, project.id)}
							title={title}
						/>
					))}
				</Group>
			)}
		</>
	);
}
