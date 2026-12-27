// The menu of Projects or Chats: another machine to start a chat on, and what other plugins add.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	Menu,
	MoreHorizIcon,
	useLinks,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { SectionActions, type SectionName } from "./section-actions.ts";

export type Choice = {
	readonly id: string;
	readonly words: string;
	readonly icon: ReactNode;
	readonly run: () => void;
};

export function SectionMenu({
	section,
	title,
	choices,
	sessions,
}: {
	readonly section: SectionName;
	readonly title: string;
	readonly choices: readonly Choice[];
	readonly sessions: readonly SessionId[];
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
	const actions = (useRegistry(SectionActions) ?? []).filter(({ sections }) => sections.includes(section));
	if (choices.length + actions.length === 0) return null;
	// After the menu has closed: what opens takes its own step in the page's history.
	const later = (run: () => void) => () => void setTimeout(run);
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("menuOf", title)}
						className={styles.action}
						data-section-menu={section}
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
						{choices.map(({ id, words, icon, run }) => (
							<Menu.Item closeOnClick icon={icon} key={id} onClick={later(run)}>
								{words}
							</Menu.Item>
						))}
						{choices.length > 0 && actions.length > 0 ? <Menu.Separator /> : null}
						{actions.map(({ id, title: words, icon: Icon, run }) => (
							<Menu.Item
								closeOnClick
								data-section-action={id}
								icon={Icon === undefined ? undefined : <Icon />}
								key={id}
								onClick={later(() => run({ section, sessions }, links))}
							>
								{text(words)}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
