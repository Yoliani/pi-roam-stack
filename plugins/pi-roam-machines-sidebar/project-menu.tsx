// The menu of a project of another machine's Pi: what the coding app's own menu of a project has from this plugin.

import { IconButton } from "@earendil-works/elanor-react";
import { Menu, MoreHorizIcon, useAction, useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { PROJECT_ACTIONS } from "./project-actions.ts";

export function ProjectMenu({ project }: { readonly project: { readonly id: string; readonly name: string } }) {
	const { t } = useMessages(messages);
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
						<Items project={project.id} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Drawn while the menu is open: what applies is asked then. */
function Items({ project }: { readonly project: string }) {
	const text = useMessageText();
	const { overlap } = useAction();
	return PROJECT_ACTIONS.filter(({ appliesTo }) => appliesTo(project)).map(({ id, title, icon: Icon, run }) => (
		<Menu.Item
			closeOnClick
			data-project-action={id}
			icon={Icon === undefined ? undefined : <Icon />}
			key={id}
			// After the menu has closed: a window takes its own step in the page's history.
			onClick={() => void setTimeout(() => void overlap(async () => run(project)))}
		>
			{text(title)}
		</Menu.Item>
	));
}
