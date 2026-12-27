// The sidebar's Captains: each captain a row that opens its chat and folds open to its crew. Rows draw through the
// coding app's own `RailRowView`, so links, folds and menus are the usual ones.

import { IconButton, SideNavigation } from "@earendil-works/elanor-react";
import { type Context, mayMake, type SelectionRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	AddThing,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	TitleIcon,
	useAction,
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
import { type HTMLAttributes, useCallback, useEffect, useId, useMemo, useState } from "react";
import { CAPTAIN_SETTINGS } from "./captain-settings.tsx";
import styles from "./captains.module.css";
import { Captain } from "./contract.ts";
import { Crew, More } from "./crew-list.tsx";
import { faceUrl, storedFace } from "./faces.ts";
import { messages } from "./messages.ts";
import { statusOf, useCaptain, workingIn } from "./on-page.ts";
import { inOrder, moved, useCaptainDrag, useCaptainOrder } from "./order.ts";
import { captainsPlugin } from "./plugin.ts";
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
	const captains = useSelection(AllCaptains, { workspace: root, screen: CodingApp });
	const place = useWorkspace(root, MAKES);
	const { loading, order, change } = useCaptainOrder();
	const rows = useMemo(() => inOrder(captains.kind === "ready" ? captains.rows : [], order), [captains, order]);
	// The same list while the same captains stand in the same order, whatever else of them changes.
	const key = rows.map(({ row }) => row).join();
	const shown = useMemo(() => (key === "" ? [] : (key.split(",") as WorkspaceId[])), [key]);
	const move = useMemo(
		() =>
			change &&
			((id: WorkspaceId, before: WorkspaceId | null, ctx: Context) =>
				change((now) => moved(now, shown, id, before), ctx)),
		[change, shown],
	);
	const drag = useCaptainDrag(shown, move);
	// All of them, as one on a later page may stand first in the person's order.
	const { overlap } = useAction();
	const more = captains.kind === "ready" && captains.moreAfter ? captains.more : undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: each page that came is what asks for the next one
	useEffect(() => {
		if (more !== undefined) void overlap(more);
	}, [more !== undefined, rows.length, overlap]);
	/** What captain `id`'s menu has for its place in the list. */
	const moves = useCallback(
		(id: WorkspaceId): MenuItems => {
			const at = shown.indexOf(id);
			if (move === undefined || change === undefined || at === -1) return [];
			const item = { kind: "run", danger: false } as const;
			const up = {
				...item,
				id: captainsPlugin.id("move-up"),
				title: messages.message("moveUp"),
				icon: ArrowUpwardIcon,
				run: (ctx: Context) => move(id, shown[at - 1] ?? null, ctx),
			};
			const down = {
				...item,
				id: captainsPlugin.id("move-down"),
				title: messages.message("moveDown"),
				icon: ArrowDownwardIcon,
				run: (ctx: Context) => move(id, shown[at + 2] ?? null, ctx),
			};
			const byName = {
				...item,
				id: captainsPlugin.id("sort-by-name"),
				title: messages.message("sortByName"),
				icon: TitleIcon,
				run: (ctx: Context) => change(() => [], ctx),
			};
			return [
				...(at > 0 ? [up] : []),
				...(at < shown.length - 1 ? [down] : []),
				...(order.length > 0 ? [byName] : []),
			];
		},
		[shown, move, change, order],
	);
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
					return { ...menu, items: menu.items.toSpliced(at + 1, 0, ...moves(row.workspace)) };
				},
			},
		}),
		[model, moves],
	);
	const makes = place.kind === "ready" && mayMake(place.held.data.makes, Captain);
	if (loading || captains.kind === "loading" || captains.kind === "unavailable") return null;
	if (captains.kind === "failed") return <ErrorLine text={captains.error} />;
	if (captains.rows.length === 0 && !makes) return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-captains="" {...drag.target}>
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
			<ErrorLine text={drag.error} />
			<SideNavigation.List>
				{rows.map((row) => (
					<CaptainItem
						asked={asked}
						dragged={drag.dragged === row.row}
						key={row.row}
						landing={drag.landing?.row === row.row ? drag.landing.side : undefined}
						model={own}
						row={row}
						source={drag.source(row.row)}
					/>
				))}
			</SideNavigation.List>
			{captains.moreAfter ? <More more={captains.more} /> : null}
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

/** One captain, and while it is open its crew. */
function CaptainItem({
	row,
	model,
	asked,
	source,
	dragged,
	landing,
}: {
	readonly row: SelectionRow<WorkspaceId>;
	readonly model: RailModel;
	readonly asked: Asked;
	/** What makes it one to drag; whether it is dragged; the side of it another would land on. */
	readonly source: HTMLAttributes<HTMLElement>;
	readonly dragged: boolean;
	readonly landing: "before" | "after" | undefined;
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
			{open && captain !== undefined ? <Crew asked={asked} captain={captain} line={line} model={model} /> : null}
		</SideNavigation.Item>
	);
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
