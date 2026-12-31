// How much a harness may do without asking, beside its model: always there where one works, with a clear word and sign, and
// changed in one press. On New it is what the person's new chats with that harness start with, in a chat what that chat
// has. What stands here is what the server has: a change shows once it is kept, never before.

import { Dropdown } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { useAction, useHeld, useMessages, usePopup, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import { HARNESSES, type HarnessId, offeredLevel } from "../harnesses.ts";
import { LEVELS, type Level, rankOf } from "../levels.ts";
import { messages } from "../messages.ts";
import type { HarnessProviderId } from "./contract.ts";
import styles from "./page.module.css";
import { ChatPermission, NewPermission } from "./permissions.ts";

/** Whether asking first is only half of it with `harness`: it changes files all the same. */
export const isPartial = (harness: HarnessId | undefined): boolean =>
	harness !== undefined && HARNESSES[harness].starts.ask.unasked !== undefined;

export function PermissionPicker({
	harness,
	level,
	most,
	error,
	isPending,
	onPick,
	label,
}: {
	/** None: for the harnesses a chat of Pi's starts, whichever they are. */
	readonly harness: HarnessId | undefined;
	readonly level: Level;
	/** The most it may be set to: its parent chat's. */
	readonly most: Level | undefined;
	readonly error: string | undefined;
	readonly isPending: boolean;
	/** None: it can't be changed by who reads this. */
	readonly onPick: ((level: Level) => void) | undefined;
	readonly label?: string;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const nameOf = (one: Level) => t("levelName", one, isPartial(harness));
	const words = (
		<span className={styles.levelNow}>
			{level === "bypass" ? <WarningIcon /> : null}
			<span>{nameOf(level)}</span>
		</span>
	);
	if (onPick === undefined)
		return (
			<span className={styles.levelText} data-harness-level={level} title={label ?? t("permission", nameOf(level))}>
				{words}
			</span>
		);
	const levels = LEVELS.filter((one) => harness === undefined || HARNESSES[harness].starts[one] !== undefined);
	const shown: Level[] = level === "own" ? [...levels, "own"] : [...levels];
	return (
		<>
			<Dropdown.Root
				disabled={isPending}
				onOpenChange={popup.onOpenChange}
				onValueChange={(next: Level | null) => {
					if (next !== null && next !== level) onPick(next);
				}}
				open={popup.open}
				value={level}
			>
				<Dropdown.Trigger
					aria-label={label ?? t("permission", nameOf(level))}
					className={styles.level}
					data-harness-level={level}
					density="compact"
					variant="ghost"
				>
					{words}
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup data-harness-levels="">
							<Dropdown.List>
								{shown.map((one) => (
									<Dropdown.Item
										data-harness-pick-level={one}
										disabled={most !== undefined && rankOf(one) > rankOf(most)}
										key={one}
										value={one}
									>
										<Dropdown.ItemText>
											<span className={styles.levelNow} data-harness-level={one}>
												{one === "bypass" ? <WarningIcon /> : null}
												<span>{nameOf(one)}</span>
											</span>
											<span className={styles.levelAbout}>
												{t("levelAbout", one, harness ?? "claude-code")}
												{one === "bypass" ? ` ${t("bypassRisk")}` : ""}
											</span>
										</Dropdown.ItemText>
										<Dropdown.ItemIndicator />
									</Dropdown.Item>
								))}
							</Dropdown.List>
							{harness !== undefined && most === undefined ? (
								<p className={styles.levelsNote} data-harness-levels-note="">
									{t("levelsNote", HARNESSES[harness].title)}
								</p>
							) : null}
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			{error === undefined ? null : (
				<span className={styles.levelError} role="alert">
					{error}
				</span>
			)}
		</>
	);
}

const IN_CHAT = ["level", "most", "found"] as const;
const ON_NEW = ["level"] as const;
const NONE: readonly HarnessId[] = [];

/** Cast: a thing of the harnesses' kind. */
const ours = (provider: ProviderId) => provider as string as HarnessProviderId;

/** The permission of a chat, or of a subagent's. */
export function ChatLevel({
	session,
	conversation,
	provider,
	harness,
	started = NONE,
	label,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly provider: ProviderId;
	/** None: Pi works here, and this is for what it starts. */
	readonly harness: HarnessId | undefined;
	/** Where Pi works: the harnesses it started. */
	readonly started?: readonly HarnessId[];
	readonly label?: string;
}) {
	const hold = useHeld(ChatPermission, { session, conversation, provider: ours(provider) }, IN_CHAT);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	if (held === undefined) return null;
	const { level, most, found } = held.data;
	const all = found.filter((one) => (harness === undefined ? started.includes(one.harness) : one.harness === harness));
	// Before a first turn: what it will start with. Of several, the one that may do most.
	const itself = all.map((one) => one.level).reduce<Level>((a, b) => (rankOf(b) > rankOf(a) ? b : a), "plan");
	const set = held.can.configure?.set;
	return (
		<PermissionPicker
			error={action.error}
			harness={harness}
			isPending={action.pending}
			label={label}
			level={harness === undefined ? (level ?? itself) : offeredLevel(harness, level ?? itself)}
			most={most ?? undefined}
			onPick={set === undefined ? undefined : (next) => void action.run((ctx) => set({ level: next }, ctx))}
		/>
	);
}

/** What the person's new chats with `harness` start with. */
export function NewLevel({
	workspace,
	provider,
	harness,
}: {
	readonly workspace: WorkspaceId;
	readonly provider: ProviderId;
	readonly harness: HarnessId;
}) {
	const hold = useHeld(NewPermission, { workspace, harness, provider: ours(provider) }, ON_NEW);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	// Often alone in its row: it keeps the row's height, so the choices below don't jump away from a press.
	if (held === undefined)
		return (
			<span aria-hidden="true" className={styles.levelAsked}>
				&nbsp;
			</span>
		);
	const set = held.can.pick?.set;
	return (
		<PermissionPicker
			error={action.error}
			harness={harness}
			isPending={action.pending}
			level={held.data.level}
			most={undefined}
			onPick={set === undefined ? undefined : (next) => void action.run((ctx) => set({ level: next }, ctx))}
		/>
	);
}
