// What other plugins add to the menus of Projects and Chats, and below their older sessions: they contribute to this
// registry, known to them by its name (`edgardo.machines.section-actions`, version 1).

import type { MessageData, SessionId } from "@earendil-works/pi-roam/v1";
import type { Links } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { web } from "./open.ts";

export type SectionName = "projects" | "chats";
export type SectionAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly icon?: ComponentType;
	/** Among each other; they stand below the section's own items. */
	readonly order: number;
	/** The sections whose menu has it. */
	readonly sections: readonly SectionName[];
	/** Whether it also stands at the end of each list of older sessions. */
	readonly older?: boolean;
	/** `sessions`: those of this Pi shown in the section. */
	readonly run: (
		at: { readonly section: SectionName; readonly sessions: readonly SessionId[] },
		links: Pick<Links, "open">,
	) => void;
};

export const SectionActions = web.registry<readonly SectionAction[], readonly SectionAction[]>("section-actions", {
	version: 1,
});
