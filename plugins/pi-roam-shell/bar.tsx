// The line above the message box while something runs: how many commands, or which one, and a press shows them. It
// stands with Pi's line about subagents: that is wrapped, not drawn again. Pi hides the row unless what stands there
// says it is that line (`data-subagents-bar`), so this one says so too.

import { Chip } from "@earendil-works/elanor-react";
import { contribute, type FacetHost, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SubagentsBar } from "@earendil-works/pi-roam/v1/web/subagents";
import { useSessionSide, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ComponentType } from "react";
import { CommandsPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { inLine, useCommands } from "./on-page.ts";
import { shellPlugin } from "./plugin.ts";
import styles from "./shell.module.css";

type BarProps = { readonly session: SessionId };

/** Takes Pi's own line from the page's registry first, and only then puts the wrapper in its place. */
export function bar(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, shellPlugin.id("bar"), (self) => {
		const components = self.registry(Components);
		const wrapper = self.writable<ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, wrapper);
		const wrap = (now: typeof components.value) => {
			if (wrapper.value.length > 0) return;
			const BuiltIn = now.get(SubagentsBar.name)?.value.component as ComponentType<BarProps> | undefined;
			if (BuiltIn !== undefined) wrapper.set([componentOf(SubagentsBar, withCommands(BuiltIn), { replaces: true })]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

function withCommands(BuiltIn: ComponentType<BarProps>) {
	return function BarWithCommands({ session }: BarProps) {
		return (
			<div className={styles.bars}>
				<BuiltIn session={session} />
				<CommandsBar session={session} />
			</div>
		);
	};
}

export function CommandsBar({ session }: BarProps) {
	const { t } = useMessages(messages);
	const now = useCommands(session);
	const side = useSessionSide();
	if (now.kind !== "ready" || side === undefined) return null;
	const running = now.value.filter((row) => row.running);
	const [first] = running;
	if (first === undefined) return null;
	const count = t("running", running.length);
	return (
		<div className={styles.bar} data-shell-bar={running.length} data-subagents-bar="">
			<Chip.Root
				className={styles.chip}
				render={
					<button
						aria-label={`${count}. ${t("openList")}`}
						onClick={() => side.open(CommandsPane, running.length === 1 ? first.id : "")}
						type="button"
					/>
				}
				variant="soft"
			>
				<Chip.Icon>
					<WorkingMark working />
				</Chip.Icon>
				<Chip.Label>
					<span className={styles.chipText}>{running.length === 1 ? inLine(first.command) : count}</span>
				</Chip.Label>
			</Chip.Root>
		</div>
	);
}
