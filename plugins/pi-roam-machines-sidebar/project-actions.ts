// What this plugin adds to a project's menu, for the coding app's own (`RailAction`) and for that of a project of another
// machine's Pi (`project-menu.tsx`). Two of them are easily taken for one another: a sub-project is made in Pi, for
// everyone; "Show inside" is this person's list alone, and says so by its verb.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { AddIcon, ComputerIcon, SubdirectoryArrowRightIcon, UndoIcon } from "@earendil-works/pi-roam/v1/web";
import type { RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentType } from "react";
import { iconNamed } from "./icons.tsx";
import { openInside } from "./inside-sheet.tsx";
import { showInside } from "./inside-store.ts";
import { idsOf, knownNow } from "./known.ts";
import { openLook } from "./look-sheet.tsx";
import { messages } from "./messages.ts";
import { holdsMore, type Parent } from "./nesting.ts";
import { web } from "./open.ts";
import { openProject } from "./project-sheet.tsx";
import { openSubProject } from "./sub-project-sheet.tsx";

export type ProjectAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly icon: ComponentType | undefined;
	readonly appliesTo: (project: string) => boolean;
	readonly run: (project: string) => void | Promise<void>;
};

const keyOf = (project: string) => knownNow().nest.keyOf.get(project);
/** Where a project stands: at the top, in another in Pi itself, or shown there. */
const standing = (project: string): "top" | "real" | "shown" => {
	const parent: Parent | undefined = knownNow().nest.parentOf.get(keyOf(project) ?? "");
	return parent === undefined ? "top" : parent.machine === undefined ? "shown" : "real";
};
const always = () => true;

export const PROJECT_ACTIONS: readonly ProjectAction[] = [
	{
		id: web.id("sub-project"),
		title: messages.message("newSubProject"),
		icon: AddIcon,
		appliesTo: (project) => {
			const key = keyOf(project);
			return key !== undefined && holdsMore(knownNow().nest, key);
		},
		run: openSubProject,
	},
	{
		id: web.id("show-inside"),
		title: messages.message("showInside"),
		icon: SubdirectoryArrowRightIcon,
		appliesTo: (project) => keyOf(project) !== undefined && standing(project) !== "real",
		run: openInside,
	},
	{
		id: web.id("stop-inside"),
		title: messages.message("stopInside"),
		icon: UndoIcon,
		appliesTo: (project) => standing(project) === "shown",
		run: async (project) => {
			const error = await showInside(idsOf(project), []);
			if (error !== undefined) throw new Error(error);
		},
	},
	{
		id: web.id("real-inside"),
		title: messages.message("realInside"),
		icon: SubdirectoryArrowRightIcon,
		appliesTo: (project) => standing(project) === "real",
		run: openInside,
	},
	{
		id: web.id("project-look"),
		title: messages.message("projectLook"),
		icon: iconNamed("palette"),
		appliesTo: always,
		run: openLook,
	},
	{
		id: web.id("project-places"),
		title: messages.message("projectPlaces"),
		icon: ComputerIcon,
		appliesTo: always,
		run: openProject,
	},
];

/** The same in the coding app's menu of a project's row, between Share and Settings. */
export const RAIL_ACTIONS: readonly RailAction[] = PROJECT_ACTIONS.map(
	({ id, title, icon, appliesTo, run }, index) => ({
		id,
		title,
		order: 73 + index,
		...(icon === undefined ? {} : { icon }),
		appliesTo: (row) =>
			row.kind === "workspace" &&
			row.workspaceKind === Project.name &&
			row.presence.kind === "present" &&
			appliesTo(row.workspace),
		run: async (row) => run(row.workspace),
	}),
);
