// A group's label in the sidebar: it folds the captains below it away and open, says while folded what goes on in it,
// and has the group's menu. Those in no group have one too, without a menu, once others are in a group.

import { Button, IconButton, SideNavigation } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	CloseIcon,
	EditIcon,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
import styles from "./captains.module.css";
import { GroupOpen } from "./group-open.ts";
import type { CaptainGroup } from "./groups.ts";
import { messages } from "./messages.ts";
import { InsideSign } from "./state-sign.tsx";

/** What goes on with a captain, what matters most first: it or its crew waits for the person, failed, works, answered. */
export const CAPTAIN_STATES = ["asks", "failed", "working", "unread"] as const;
export type CaptainState = (typeof CAPTAIN_STATES)[number];

/** What a group's menu does; what it can't do now is left out. */
export type GroupActs = {
	readonly up: ((ctx: Context) => Promise<unknown>) | undefined;
	readonly down: ((ctx: Context) => Promise<unknown>) | undefined;
	readonly remove: (ctx: Context) => Promise<unknown>;
	/** Asks for its new name. */
	readonly rename: () => void;
};

export function GroupHead({
	group,
	count,
	state,
	acts,
	run,
	isLanding,
}: {
	/** `null`: those in none. */
	readonly group: CaptainGroup | null;
	readonly count: number;
	readonly state: CaptainState | undefined;
	/** Left out: no menu. */
	readonly acts: GroupActs | undefined;
	readonly run: (act: (ctx: Context) => Promise<unknown>) => void;
	/** Whether a dragged captain would land in it. */
	readonly isLanding: boolean;
}) {
	const { t } = useMessages(messages);
	const id = group?.id ?? "";
	const name = group?.name ?? t("ungrouped");
	const [open, setOpen] = usePageSlot(GroupOpen, id);
	return (
		<SideNavigation.Item
			className={styles.group}
			data-captain-label={id}
			data-captain-landing={isLanding ? "label" : undefined}
		>
			<Button
				aria-expanded={open}
				className={styles.groupFold}
				data-captain-group-fold=""
				hierarchy="tertiary"
				onClick={() => setOpen(!open)}
			>
				<span className={styles.groupName} title={name}>
					{name}
				</span>
				<KeyboardArrowDownIcon />
				{open || state === undefined ? null : (
					<span
						aria-label={t("groupMark", state)}
						className={styles.inside}
						data-captain-group-mark={state}
						data-inside={state}
						role="img"
						title={t("groupMark", state)}
					>
						<InsideSign state={state} />
					</span>
				)}
				{open ? null : <span className={styles.groupEnd}>{count}</span>}
			</Button>
			{group === null || acts === undefined ? null : <GroupMenu acts={acts} group={group} run={run} />}
		</SideNavigation.Item>
	);
}

function GroupMenu({
	group: { name },
	acts: { up, down, remove, rename },
	run,
}: {
	readonly group: CaptainGroup;
	readonly acts: GroupActs;
	readonly run: (act: (ctx: Context) => Promise<unknown>) => void;
}) {
	const { t } = useMessages(messages);
	// The sheet that opens takes the focus itself.
	const opens = useRef(false);
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("groupMenu", name)}
						className={styles.groupMore}
						data-captain-group-more=""
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup
						finalFocus={(how) => {
							const isBack = !opens.current && (how === "keyboard" || how === "");
							opens.current = false;
							return isBack;
						}}
					>
						<Menu.Item
							closeOnClick
							icon={<EditIcon />}
							onClick={() => {
								opens.current = true;
								rename();
							}}
						>
							{t("renameGroup")}
						</Menu.Item>
						{up === undefined ? null : (
							<Menu.Item closeOnClick icon={<ArrowUpwardIcon />} onClick={() => run(up)}>
								{t("moveUp")}
							</Menu.Item>
						)}
						{down === undefined ? null : (
							<Menu.Item closeOnClick icon={<ArrowDownwardIcon />} onClick={() => run(down)}>
								{t("moveDown")}
							</Menu.Item>
						)}
						<Menu.Separator />
						<Menu.Item closeOnClick icon={<CloseIcon />} onClick={() => run(remove)}>
							{t("removeGroup")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
