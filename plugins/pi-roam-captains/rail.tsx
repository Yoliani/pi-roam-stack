// The sidebar's Captains: each captain a row that opens its chat and folds open to its crew, under the labels of the
// person's groups once there is one. Rows draw through the coding app's own `RailRowView`, so links, folds and menus are
// the usual ones.

import { IconButton, SideNavigation } from "@earendil-works/elanor-react";
import { type Context, mayMake, type SelectionRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	AddThing,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	CloseIcon,
	ErrorLine,
	FolderIcon,
	KeyboardArrowDownIcon,
	slotOf,
	TitleIcon,
	useAction,
	useHost,
	useLinks,
	useMessages,
	useMessageText,
	useSelection,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
	type CodingRailRow,
	type RailModel,
	type RailRow,
	RailRowView,
	type RowMenu,
} from "@earendil-works/pi-roam/v1/web/coding";
import { type RowStatus, reasonOf, SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type HTMLAttributes,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { CAPTAIN_SETTINGS } from "./captain-settings.tsx";
import styles from "./captains.module.css";
import { Captain } from "./contract.ts";
import { Crew, crewRow, More } from "./crew-list.tsx";
import { faceUrl, storedFace } from "./faces.ts";
import { CAPTAIN_STATES, type CaptainState, type GroupActs, GroupHead } from "./group-head.tsx";
import { GroupOpen } from "./group-open.ts";
import { GroupSheet, type GroupTask } from "./group-sheet.tsx";
import { inGroups, movedGroup, putIn, withoutGroup } from "./groups.ts";
import { messages } from "./messages.ts";
import { type SessionRow, statusOf, useCaptain, workingIn } from "./on-page.ts";
import { inOrder, type Landing, moved, useCaptainDrag, useKept } from "./order.ts";
import { captainsPlugin } from "./plugin.ts";
import { CaptainGroups, CaptainOrder } from "./preferences.ts";
import { type Asked, useAsked } from "./requests.ts";
import { AllCaptains } from "./selections.ts";

type MenuItems = Extract<RowMenu, { readonly kind: "ready" }>["items"];

type SectionProps = { readonly root: WorkspaceId; readonly model: RailModel };

const MAKES = ["makes"] as const;

/** The section: nothing for a reader who has no captain and may make none. */
export function CaptainsSection({ root, model }: SectionProps) {
	const { t } = useMessages(messages);
	const label = useId();
	const [making, setMaking] = useState(false);
	const { asked } = useAsked();
	const place = useWorkspace(root, MAKES);
	const captains = useSelection(AllCaptains, { workspace: root, screen: CodingApp });
	const order = useKept(CaptainOrder);
	const groups = useKept(CaptainGroups);
	const rows = useMemo(
		() => inOrder(captains.kind === "ready" ? captains.rows : [], order.value),
		[captains, order.value],
	);
	const parts = useMemo(() => inGroups(rows, groups.value), [rows, groups.value]);
	const [task, setTask] = useState<GroupTask>();
	const host = useHost();
	const { overlap, error } = useAction();
	// All of them, as one on a later page may stand first in the person's order.
	const more = captains.kind === "ready" && captains.moreAfter ? captains.more : undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: each page that came is what asks for the next one
	useEffect(() => {
		if (more !== undefined) void overlap(more);
	}, [more !== undefined, rows.length, overlap]);
	const folded = useFolded(parts.map(({ group }) => group?.id ?? ""));
	const isLabelled = parts.some(({ group }) => group !== null);
	const changeOrder = order.change;
	const changeGroups = groups.change;
	const isOrdered = order.value.length > 0;
	// The same lists while the same captains stand in the same order, whatever else of them changes.
	const key = JSON.stringify({
		shown: rows.map(({ row }) => row),
		lists: parts.map((part) => ({ group: part.group?.id ?? null, captains: part.rows.map(({ row }) => row) })),
	});
	const { shown, lists } = useMemo(() => JSON.parse(key) as Lists, [key]);
	const move = useMemo(
		() =>
			changeOrder &&
			((id: WorkspaceId, before: WorkspaceId | null, ctx: Context) =>
				changeOrder((now) => moved(now, shown, id, before), ctx)),
		[changeOrder, shown],
	);
	const drag = useCaptainDrag(
		lists.map((list) => ({ ...list, folded: isLabelled && folded.has(list.group ?? "") })),
		move &&
			changeGroups &&
			((id, { group, before }, ctx) => {
				const from = lists.find(({ captains }) => captains.includes(id));
				return Promise.all([
					from?.group === group ? null : changeGroups((now) => putIn(now, shown, id, group), ctx),
					before === undefined ? null : move(id, before, ctx),
				]);
			}),
	);
	// Once the menu it is asked in has closed: that would take a sheet above it along.
	const ask = useCallback((next: GroupTask) => void setTimeout(() => setTask(next)), []);
	/** What the menu of captain `id`, called `name`, has for its place in the list. */
	const moves = useCallback(
		(id: WorkspaceId, name: string): MenuItems => {
			const list = lists.find(({ captains }) => captains.includes(id));
			if (move === undefined || changeOrder === undefined || changeGroups === undefined || list === undefined)
				return [];
			const { group: own, captains: among } = list;
			const at = among.indexOf(id);
			const others = lists.filter(({ group }) => group !== null && group !== own);
			const item = { kind: "run", danger: false } as const;
			const up = {
				...item,
				id: captainsPlugin.id("move-up"),
				title: messages.message("moveUp"),
				icon: ArrowUpwardIcon,
				run: (ctx: Context) => move(id, among[at - 1] ?? null, ctx),
			};
			const down = {
				...item,
				id: captainsPlugin.id("move-down"),
				title: messages.message("moveDown"),
				icon: ArrowDownwardIcon,
				run: (ctx: Context) => move(id, among[at + 2] ?? null, ctx),
			};
			const toGroup = {
				...item,
				id: captainsPlugin.id("move-to-group"),
				title: messages.message("moveToGroup"),
				icon: FolderIcon,
				run: async () => ask({ kind: "move", captain: id, name }),
			};
			const newGroup = {
				...item,
				id: captainsPlugin.id("new-group"),
				title: messages.message("newGroup"),
				icon: AddIcon,
				run: async () => ask({ kind: "new", captain: id, name }),
			};
			const leave = {
				...item,
				id: captainsPlugin.id("leave-group"),
				title: messages.message("leaveGroup"),
				icon: CloseIcon,
				run: async (ctx: Context) => {
					await changeGroups((now) => putIn(now, shown, id, null), ctx);
					// It stays in sight.
					slotOf(host, GroupOpen, "").set(true);
				},
			};
			const byName = {
				...item,
				id: captainsPlugin.id("sort-by-name"),
				title: messages.message("sortByName"),
				icon: TitleIcon,
				run: (ctx: Context) => changeOrder(() => [], ctx),
			};
			return [
				...(at > 0 ? [up] : []),
				...(at < among.length - 1 ? [down] : []),
				...(others.length > 0 ? [toGroup] : []),
				newGroup,
				...(own === null ? [] : [leave]),
				...(isOrdered ? [byName] : []),
			];
		},
		[lists, shown, move, changeOrder, changeGroups, isOrdered, ask, host],
	);
	/** What each captain says of itself, for the label of its group. */
	const [states, setStates] = useState<ReadonlyMap<WorkspaceId, CaptainState | undefined>>(NO_STATES);
	const tell = useCallback(
		(id: WorkspaceId, state: CaptainState | undefined) =>
			setStates((was) => (was.get(id) === state ? was : new Map(was).set(id, state))),
		[],
	);
	const section = useRef<HTMLDivElement>(null);
	const visible = lists.flatMap(({ group }) => group ?? []);
	const actsOf = (id: string, name: string, first: WorkspaceId | undefined): GroupActs | undefined => {
		if (changeGroups === undefined) return undefined;
		const at = visible.indexOf(id);
		const by = (step: 1 | -1) => (ctx: Context) => changeGroups((now) => movedGroup(now, visible, id, step), ctx);
		return {
			up: at > 0 ? by(-1) : undefined,
			down: at < visible.length - 1 ? by(1) : undefined,
			rename: () => ask({ kind: "rename", group: id, name }),
			remove: async (ctx) => {
				await changeGroups((now) => withoutGroup(now, id), ctx);
				// Its label is gone, and the focus with it: on to its first captain, or what that is folded in.
				setTimeout(() => {
					if (document.activeElement !== document.body) return;
					const link = section.current?.querySelector<HTMLElement>(`[data-captain="${first}"] [data-coding-row]`);
					const seen = link?.checkVisibility() ? link : section.current?.querySelector<HTMLElement>(LAST_LABEL);
					seen?.focus();
				});
			},
		};
	};
	// The face stands beside the row, so the row draws no icon or fold of its own.
	const own = useMemo(
		(): RailModel => ({
			...model,
			look: (row) => {
				const look = model.look(row);
				return row.kind === "workspace" && row.workspaceKind === Captain.name ? { ...look, lead: "none" } : look;
			},
			menus: {
				...model.menus,
				menu: (row, levels) => {
					const menu = model.menus.menu(row, levels);
					if (menu.kind !== "ready") return menu;
					const at = menu.items.findIndex(({ id }) => id === CAPTAIN_SETTINGS.id);
					return { ...menu, items: menu.items.toSpliced(at + 1, 0, ...moves(row.workspace, row.name)) };
				},
			},
		}),
		[model, moves],
	);
	const makes = place.kind === "ready" && mayMake(place.held.data.makes, Captain);
	if (order.loading || groups.loading || captains.kind === "loading" || captains.kind === "unavailable") return null;
	if (captains.kind === "failed") return <ErrorLine text={captains.error} />;
	if (captains.rows.length === 0 && !makes) return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-captains="" ref={section} {...drag.target}>
			<div className={styles.head}>
				<span className={styles.label} id={label}>
					{t("captains")}
				</span>
				{makes ? (
					<IconButton
						aria-label={t("newCaptain")}
						data-captain-new=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setMaking(true)}
					>
						<AddIcon />
					</IconButton>
				) : null}
			</div>
			<ErrorLine text={drag.error ?? error} />
			{/* One list, labels and captains alike: a captain that changes its group stays the row it was. */}
			<SideNavigation.List>
				{parts.flatMap(({ group, rows }) => {
					const id = group?.id ?? "";
					const isFolded = isLabelled && folded.has(id);
					const inside = new Set(rows.map(({ row }) => states.get(row)));
					return [
						isLabelled ? (
							<GroupHead
								acts={group === null ? undefined : actsOf(id, group.name, rows[0]?.row)}
								count={rows.length}
								group={group}
								isLanding={drag.landing?.mark === "label" && drag.landing.group === (group?.id ?? null)}
								key={`group ${id}`}
								run={(act) => void overlap(act)}
								state={CAPTAIN_STATES.find((state) => inside.has(state))}
							/>
						) : null,
						...rows.map((row) => (
							<CaptainItem
								asked={asked}
								dragged={drag.dragged === row.row}
								folded={isFolded}
								key={row.row}
								landing={landingOn(drag.landing, row.row)}
								model={own}
								row={row}
								source={drag.source(row.row)}
								tell={tell}
							/>
						)),
					];
				})}
			</SideNavigation.List>
			{captains.moreAfter ? <More more={captains.more} /> : null}
			{task === undefined || changeGroups === undefined ? null : (
				<GroupSheet
					change={changeGroups}
					groups={parts.flatMap(({ group }) => group ?? [])}
					onClose={() => setTask(undefined)}
					own={
						lists.find(({ captains }) => task.kind !== "rename" && captains.includes(task.captain))?.group ?? null
					}
					shown={shown}
					task={task}
				/>
			)}
			{making ? (
				<AddThing
					onAdded={() => setMaking(false)}
					onClose={() => setMaking(false)}
					opens
					start={{ kind: Captain.name }}
					workspace={root}
				/>
			) : null}
		</SideNavigation.Root>
	);
}

/** Every captain in the person's order, and those of each group (`null`: of none). */
type Lists = {
	readonly shown: readonly WorkspaceId[];
	readonly lists: readonly { readonly group: string | null; readonly captains: readonly WorkspaceId[] }[];
};

const NO_STATES: ReadonlyMap<WorkspaceId, CaptainState | undefined> = new Map();
/** The label of those in no group, which stand last. */
const LAST_LABEL = '[data-captain-label=""] [data-captain-group-fold]';

/** The groups among `ids` that are folded. */
function useFolded(ids: readonly string[]): ReadonlySet<string> {
	const host = useHost();
	const key = JSON.stringify(ids);
	const slots = useMemo(() => {
		const all = (JSON.parse(key) as string[]).map((id) => ({ id, slot: slotOf(host, GroupOpen, id) }));
		return {
			subscribe: (hear: () => void) => {
				const ends = all.map(({ slot }) => slot.subscribe(hear));
				return () => {
					for (const end of ends) end();
				};
			},
			read: () => JSON.stringify(all.filter(({ slot }) => !slot.read()).map(({ id }) => id)),
		};
	}, [host, key]);
	const folded = useSyncExternalStore(slots.subscribe, slots.read);
	return useMemo(() => new Set(JSON.parse(folded) as string[]), [folded]);
}

/** The side of captain `row` the dragged one would land on. */
const landingOn = (landing: Landing | undefined, row: WorkspaceId) =>
	typeof landing?.mark === "object" && landing.mark.row === row ? landing.mark.side : undefined;

/** One captain, and while it is open its crew. */
function CaptainItem({
	row,
	model,
	asked,
	source,
	dragged,
	landing,
	folded,
	tell,
}: {
	readonly row: SelectionRow<WorkspaceId>;
	readonly model: RailModel;
	readonly asked: Asked;
	/** What makes it one to drag; whether it is dragged; the side of it another would land on. */
	readonly source: HTMLAttributes<HTMLElement>;
	readonly dragged: boolean;
	readonly landing: "before" | "after" | undefined;
	/** Whether its group is folded: it shows only while it is on screen. */
	readonly folded: boolean;
	/** Hears what goes on with it. */
	readonly tell: (captain: WorkspaceId, state: CaptainState | undefined) => void;
}) {
	const text = useMessageText();
	const { t } = useMessages(messages);
	const links = useLinks();
	const opening = model.state.useOpening(row.row);
	const captain = useCaptain(row.row);
	const line = useMemo((): RailRow => {
		const { touchedAt, attention, summary, marks } = row;
		return {
			kind: "workspace",
			workspace: row.row,
			workspaceKind: row.kind,
			name: row.name,
			path: [row.parent, row.row],
			presence: { kind: "present", touchedAt, attention, summary, marks },
			access: undefined,
		};
	}, [row]);
	const open = opening !== "folded";
	const href = model.linkOf(line);
	const busy = captain?.crew.find((session) => statusOf(session) === "working");
	const waiting = [captain?.chat, ...(captain?.crew ?? [])].find((session) => session && asked.has(session.workspace));
	const title = waiting === undefined ? undefined : asked.get(waiting.workspace)?.[0]?.words;
	const chat = captain?.chat === undefined ? "idle" : statusOf(captain.chat);
	const state: CaptainState | undefined =
		waiting !== undefined || captain?.proposal
			? "asks"
			: chat === "failed"
				? "failed"
				: busy !== undefined
					? "working"
					: chat === "idle"
						? undefined
						: chat;
	useLayoutEffect(() => tell(row.row, state), [tell, row.row, state]);
	const question =
		waiting === undefined ? undefined : typeof title === "object" ? text(title) : (title ?? t("waiting"));
	// Nothing to say under its name: then the name stands in the middle of its face.
	const said =
		question ?? (captain?.proposal ? t("goalPill", captain.proposal) : (busy?.name ?? captain?.about ?? ""));
	const askedIn =
		waiting === undefined || waiting === captain?.chat
			? undefined
			: links.href({ kind: "workspace", workspace: waiting.workspace });
	return (
		<SideNavigation.Item
			className={styles.item}
			data-captain={row.row}
			data-captain-dragged={dragged ? "" : undefined}
			data-captain-folded={folded ? "" : undefined}
			data-captain-landing={landing}
		>
			<div className={styles.captain} {...source}>
				<img alt="" className={styles.face} src={faceUrl(storedFace(row.summary), row.row)} />
				<div className={styles.lines} data-lone={said === "" ? "" : undefined}>
					<RailRowView model={model} row={line} />
					<div className={styles.under}>
						{question === undefined ? (
							<span className={styles.now} data-asks={captain?.proposal ? "" : undefined}>
								{said}
							</span>
						) : (
							<a className={styles.now} data-asks="" href={askedIn ?? href}>
								{question}
							</a>
						)}
						{captain === undefined ? null : (
							<IconButton
								aria-expanded={open}
								aria-label={t(open ? "hideCrew" : "showCrew", row.name)}
								className={styles.crewFold}
								data-captain-fold=""
								density="compact"
								hierarchy="tertiary"
								onClick={() => model.toggle(row.row, !open)}
							>
								<KeyboardArrowDownIcon />
							</IconButton>
						)}
					</div>
				</div>
			</div>
			{folded && !open
				? captain?.crew.map((row) => <OnScreen key={row.workspace} line={line} model={model} row={row} />)
				: null}
			{open && captain !== undefined ? <Crew asked={asked} captain={captain} line={line} model={model} /> : null}
		</SideNavigation.Item>
	);
}

/** Marks a captain in a folded group whose crew's session is on screen while its crew is folded too. */
function OnScreen({
	row,
	line,
	model,
}: {
	readonly row: SessionRow;
	readonly line: RailRow;
	readonly model: RailModel;
}) {
	const crew = useMemo(() => crewRow(row, line), [row, line]);
	return model.state.useSelected(crew) ? <span data-captain-crew-shown="" hidden /> : null;
}

/** A captain's face in a row's icon. */
function CaptainFace({ row }: { readonly row: RailRow }) {
	// From the captain itself: a row another section makes may carry no summary.
	const captain = useCaptain(row.workspace);
	return captain === undefined ? null : <img alt="" className={styles.smallFace} src={captain.face} />;
}

/** Its chat's status at a captain's row's end. */
function CaptainMark({ row }: { readonly row: RailRow }) {
	const chat = useCaptain(row.workspace)?.chat;
	const status = chat === undefined ? "idle" : statusOf(chat);
	if (chat === undefined || status === "idle") return null;
	return <SessionMark reason={reasonOf(chat.presence as RowStatus)} status={status} />;
}

/** While its chat rests: how many of its crew work. */
function CaptainLine({ row }: { readonly row: RailRow }) {
	const { t } = useMessages(messages);
	const working = workingIn(useCaptain(row.workspace)?.crew ?? []);
	return working === 0 ? null : <span>{t("working", working)}</span>;
}

/** How captains look wherever the sidebar shows one. */
export const CAPTAIN_ROWS: CodingRailRow = {
	kind: Captain.name,
	icon: CaptainFace,
	mark: CaptainMark,
	line: CaptainLine,
	actions: [CAPTAIN_SETTINGS],
};
