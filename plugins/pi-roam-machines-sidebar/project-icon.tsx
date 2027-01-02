// A project's icon wherever the page draws one: what the person chose (`looks.ts`), else the folder, open while its row
// is; in a row of two lines that folder too stands on a tile. The name beside it says which project it is, so the icon is hidden from screen readers.

import { Project } from "@earendil-works/pi-roam/v1/coding";
import { FolderIcon, FolderOpenIcon } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailRow, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, useContext } from "react";
import { iconNamed } from "./icons.tsx";
import { useLook } from "./look-store.ts";
import { drawnOf, type Look, NO_LOOK, tintOf } from "./looks.ts";
import styles from "./project-icon.module.css";
import { Tiled } from "./tiled.ts";

export function LookIcon({ look }: { readonly look: Look | undefined }) {
	const { icon, color } = look ?? NO_LOOK;
	const tiled = useContext(Tiled);
	const tint = tintOf(color);
	const drawn = drawnOf(icon);
	const Icon = drawn?.kind === "icon" ? iconNamed(drawn.name) : undefined;
	// One of a later version is a folder here, and stays what it is where it is kept.
	const isFolder = drawn === undefined || (drawn.kind === "icon" && Icon === undefined);
	const folder = (
		<>
			<FolderIcon className={styles.closed} />
			<FolderOpenIcon className={styles.opened} />
		</>
	);
	if (isFolder && tint === undefined && !tiled) return folder;
	return (
		<span
			aria-hidden="true"
			className={tiled ? `${styles.look} ${styles.large}` : styles.look}
			data-project-look={isFolder ? "folder" : drawn.kind === "icon" ? drawn.name : drawn.text}
			data-shape={isFolder ? "icon" : drawn.kind}
			data-project-tint={tint}
		>
			{isFolder ? folder : Icon !== undefined ? <Icon /> : drawn.kind === "icon" ? null : drawn.text}
		</span>
	);
}

/** The icon of the project `project`, by its id on whichever Pi has it. */
export function ProjectIcon({ project }: { readonly project: string }) {
	return <LookIcon look={useLook(project)} />;
}

/** How every project's row looks in the coding app's sidebar: the lists here, the usual tree, a phone's menu. */
export const PROJECT_ROWS: CodingRailRow = {
	kind: Project.name,
	icon: ({ row }: { readonly row: RailRow }) => <ProjectIcon project={row.workspace} />,
};

const icons = new Map<string, ComponentType>();

/** `project`'s icon as a component, for lists that take one: the same for the same project. */
export function iconOf(project: string): ComponentType {
	const known = icons.get(project);
	if (known !== undefined) return known;
	const made = () => <ProjectIcon project={project} />;
	icons.set(project, made);
	return made;
}
