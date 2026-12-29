// The line above the message box while something runs: how many commands, or which one, and a press shows them; and
// while the agent waits for a long `bash` command, a button that moves it to the background. It
// stands with Pi's line about subagents: that is wrapped, not drawn again. Pi hides the row unless what stands there
// says it is that line (`data-subagents-bar`), so this one says so too.

import { Chip } from "@earendil-works/elanor-react";
import { contribute, type FacetHost, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	SubdirectoryArrowRightIcon,
	useAction,
	useCommand,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SubagentsBar } from "@earendil-works/pi-roam/v1/web/subagents";
import { useSessionSide, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ComponentType } from "react";
import { CommandsPane, MoveCommand } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { type Calls, inLine, isAtWork, useCommands, type WaitingCall } from "./on-page.ts";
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

/** Pi's own line, with this plugin's pills beside it. */
export function withCommands(BuiltIn: ComponentType<BarProps>) {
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
	if (now.kind !== "ready") return null;
	const { commands, waiting } = now.value;
	const running = commands.filter(isAtWork);
	const [first] = running;
	const count = t("running", running.length);
	return (
		<>
			{first === undefined || side === undefined ? null : (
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
			)}
			{/* Another command, another try: what the last one was refused for goes. */}
			<Move calls={now.calls} key={waiting[0]?.call ?? ""} waiting={waiting} />
		</>
	);
}

/** The command the agent waits for longest, with a button that moves it to the background; the tab has the others. */
function Move({ waiting, calls }: { readonly waiting: readonly WaitingCall[]; readonly calls: Calls }) {
	const { t } = useMessages(messages);
	const { run, pending, error } = useAction();
	const [first] = waiting;
	const move = first === undefined || pending ? undefined : () => run((ctx) => calls.move({ call: first.call }, ctx));
	useCommand(MoveCommand, move);
	if (first === undefined) return null;
	const line = inLine(first.command);
	return (
		<>
			<div className={`${styles.bar} ${styles.move}`} data-shell-waiting={waiting.length} data-subagents-bar="">
				<Chip.Root
					className={styles.chip}
					render={
						<button
							aria-busy={pending}
							aria-disabled={pending}
							aria-label={t("moveNamed", line)}
							onClick={() => void move?.()}
							title={`${line}\n${t("moveNote")}`}
							type="button"
						/>
					}
					variant="soft"
				>
					<Chip.Icon>{pending ? <WorkingMark working /> : <SubdirectoryArrowRightIcon />}</Chip.Icon>
					<Chip.Label>
						<span className={styles.chipText}>{t("move")}</span>
					</Chip.Label>
				</Chip.Root>
			</div>
			{error === undefined ? null : (
				<div className={`${styles.bar} ${styles.move}`} data-shell-refused="">
					<Chip.Root
						className={`${styles.chip} ${styles.refused}`}
						role="alert"
						semantic="negative"
						variant="soft"
					>
						<Chip.Label>{error}</Chip.Label>
					</Chip.Root>
				</div>
			)}
		</>
	);
}
