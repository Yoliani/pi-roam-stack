// The menu of a project of another machine's Pi: what the coding app's own menu of a project has from this plugin.

import { IconButton } from "@earendil-works/elanor-react";
import { ComputerIcon, Menu, MoreHorizIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { iconNamed } from "./icons.tsx";
import { openLook } from "./look-sheet.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { openProject } from "./project-sheet.tsx";

const PaletteIcon = iconNamed("palette")!;

export function ProjectMenu({ project }: { readonly project: { readonly id: string; readonly name: string } }) {
	const { t } = useMessages(messages);
	// After the menu has closed: a window takes its own step in the page's history.
	const later = (open: (id: string) => void) => () => void setTimeout(() => open(project.id));
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("menuOf", project.name)}
						className={styles.remoteNew}
						data-project-menu={project.id}
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						<Menu.Item closeOnClick icon={<PaletteIcon />} onClick={later(openLook)}>
							{t("projectLook")}
						</Menu.Item>
						<Menu.Item closeOnClick icon={<ComputerIcon />} onClick={later(openProject)}>
							{t("projectPlaces")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
