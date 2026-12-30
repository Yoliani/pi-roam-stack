// The small sheet of the person's groups, opened from the menus in the sidebar: names a new group for a captain, picks
// the one it moves to, or names a group anew. It is Pi's own row sheet, so on a phone the sidebar stays open below it.

import { Button, Field, Input } from "@earendil-works/elanor-react";
import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ErrorLine,
	FolderIcon,
	RowList,
	RowSheet,
	slotOf,
	useAction,
	useHost,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./captains.module.css";
import { GroupOpen } from "./group-open.ts";
import { type CaptainGroup, GROUP_NAME_MAX, groupName, putIn, putInNew, renamed, sameName } from "./groups.ts";
import { messages } from "./messages.ts";

/** What the sheet is for: a captain and a new group or another one, or a group and its new name. */
export type GroupTask =
	| { readonly kind: "new" | "move"; readonly captain: WorkspaceId; readonly name: string }
	| { readonly kind: "rename"; readonly group: string; readonly name: string };

/** Changes what the person has of groups. */
export type ChangeGroups = (to: (groups: CaptainGroup[]) => CaptainGroup[], ctx: Context) => Promise<void>;

export function GroupSheet({
	task,
	groups,
	own,
	shown,
	change,
	onClose,
}: {
	readonly task: GroupTask;
	/** The groups the sidebar shows, as they are now. */
	readonly groups: readonly CaptainGroup[];
	/** The one the captain is in. */
	readonly own: string | null;
	/** Every captain the sidebar has. */
	readonly shown: readonly WorkspaceId[];
	readonly change: ChangeGroups;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const host = useHost();
	const action = useAction();
	const keep = (to: (groups: CaptainGroup[]) => CaptainGroup[], close: () => void) =>
		void action.run(async (ctx) => {
			let next: readonly CaptainGroup[] = [];
			await change((now) => {
				const kept = to(now);
				next = kept;
				return kept;
			}, ctx);
			// The group it moved to opens: the captain stays in sight.
			const into = task.kind === "rename" ? undefined : next.find(({ captains }) => captains.includes(task.captain));
			if (into !== undefined) slotOf(host, GroupOpen, into.id).set(true);
			close();
		});
	const names = (all: readonly CaptainGroup[]) => all.map(({ name }) => name);
	const title = { new: "newGroupTitle", move: "moveToGroupTitle", rename: "renameGroupTitle" } as const;
	return (
		<RowSheet
			data={{ "data-captain-group-sheet": task.kind }}
			Icon={FolderIcon}
			line={task.name}
			onClose={onClose}
			title={t(title[task.kind])}
		>
			{({ close }) =>
				task.kind === "move" ? (
					<>
						<RowList>
							{groups
								.filter(({ id }) => id !== own)
								.map(({ id, name }) => (
									<ActionRow
										data={{ "data-captain-group-choice": id }}
										disabled={action.pending}
										Icon={FolderIcon}
										key={id}
										label={name}
										onChoose={() => keep((now) => putIn(now, shown, task.captain, id), close)}
										plain
									/>
								))}
						</RowList>
						<ErrorLine text={action.error} />
					</>
				) : task.kind === "rename" ? (
					<NameForm
						act={t("saveName")}
						error={action.error}
						name={task.name}
						onName={(name) => keep((now) => renamed(now, task.group, name), close)}
						pending={action.pending}
						taken={names(groups.filter(({ id }) => id !== task.group))}
					/>
				) : (
					<NameForm
						act={t("makeGroup")}
						error={action.error}
						name=""
						onName={(name) => keep((now) => putInNew(now, shown, task.captain, { id: newId(), name }), close)}
						pending={action.pending}
						taken={names(groups)}
					/>
				)
			}
		</RowSheet>
	);
}

/** An id no other group of the person has; `randomUUID` is missing where the page isn't on HTTPS. */
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(36)).join("-");

/** One name and its button; Enter presses it. */
function NameForm({
	name,
	act,
	taken,
	onName,
	pending,
	error,
}: {
	readonly name: string;
	readonly act: string;
	/** The names of the other groups. */
	readonly taken: readonly string[];
	readonly onName: (name: string) => void;
	readonly pending: boolean;
	readonly error: string | undefined;
}) {
	const { t } = useMessages(messages);
	const [typed, setTyped] = useState(name);
	const next = groupName(typed);
	const twin = taken.find((each) => sameName(each, next));
	const why =
		twin !== undefined ? t("groupTaken", twin) : sameName(next, t("ungrouped")) ? t("groupReserved") : undefined;
	return (
		<form
			className={styles.groupForm}
			onSubmit={(event) => {
				event.preventDefault();
				if (next !== "" && why === undefined && !pending) onName(next);
			}}
		>
			<Field.Root className={styles.field} invalid={why !== undefined}>
				<Field.Label>{t("groupName")}</Field.Label>
				<Input
					autoComplete="off"
					autoFocus
					data-captain-group-name=""
					maxLength={GROUP_NAME_MAX}
					onFocus={(event) => event.currentTarget.select()}
					onValueChange={(value: string) => setTyped(value)}
					value={typed}
				/>
				<Field.Description>{t("groupHint")}</Field.Description>
			</Field.Root>
			<ErrorLine text={why ?? error} />
			<div className={styles.groupAct}>
				<Button
					data-captain-group-save=""
					disabled={next === "" || why !== undefined}
					pending={pending}
					type="submit"
				>
					{act}
				</Button>
			</div>
		</form>
	);
}
