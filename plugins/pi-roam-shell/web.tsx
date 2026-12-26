// The plugin on the page: the line above the message box, the tab, a machine's list, what a message of ended commands
// shows, and the agents' tools in Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, command, TerminalIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsParts } from "@earendil-works/pi-roam/v1/web/environments";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { entryRenderer, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { bar } from "./bar.tsx";
import { ShellTools, SWITCHES } from "./contract.ts";
import { CommandsPane, MoveCommand } from "./contract.web.ts";
import { MachinePart } from "./machine-part.tsx";
import { messages } from "./messages.ts";
import { type ToldCommand, ToldEntry } from "./own.ts";
import { commandRoute, Pane } from "./pane.tsx";
import { shellPlugin } from "./plugin.ts";
import styles from "./shell.module.css";

const labelOf = (tool: (typeof SWITCHES)[number]) => ({ label: messages.message("tool", tool) });

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	bar(host);
	command(self, MoveCommand);
	self.contribute(SessionParts, [
		sidePart({
			token: CommandsPane,
			title: messages.message("title"),
			icon: TerminalIcon,
			component: Pane,
			route: commandRoute,
		}),
	]);
	self.contribute(MachineSettingsParts, [{ slot: "end", part: shellPlugin.id("machine"), component: MachinePart }]);
	entryRenderer(self, ToldEntry, ({ entry }) => <Told commands={entry.data.commands} />);
	switchesPage(self, ShellTools, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: TerminalIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			start: labelOf("start"),
			list: labelOf("list"),
			read: labelOf("read"),
			wait: labelOf("wait"),
			write: labelOf("write"),
			stop: labelOf("stop"),
			restart: labelOf("restart"),
			open: labelOf("open"),
			send: labelOf("send"),
			close: labelOf("close"),
			move: labelOf("move"),
		},
	});
});

/** The message the agents got, in short. */
function Told({ commands }: { readonly commands: readonly ToldCommand[] }) {
	const { t } = useMessages(messages);
	return (
		<ul className={styles.told} data-shell-told="">
			{commands.map(({ id, command, why, exit }) => {
				const words =
					why === "person"
						? t("whyPerson")
						: why === "restarted"
							? t("whyRestarted")
							: exit === ""
								? t("whyLost")
								: exit === "0"
									? t("done")
									: t("exit", Number(exit));
				return (
					<li key={id}>
						<span className={styles.line}>{command.replace(/\s+/g, " ")}</span>
						<span className={styles.quiet}>{words}</span>
					</li>
				);
			})}
		</ul>
	);
}
