// The sidebar's part: one quiet row, "24 done", that opens the newest archived in place, as a captain's crew does, and
// the way to the rule and the history. And the menu items: on a project, to archive its finished sessions; on a
// session, to keep it.

import { Button } from "@earendil-works/elanor-react";
import {
	contribute,
	type FacetHost,
	MyMarks,
	type PiRoamPrincipal,
	plugin,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArchiveIcon,
	ErrorLine,
	HistoryIcon,
	KeyboardArrowDownIcon,
	type Links,
	LockIcon,
	type Target,
	useAction,
	useLinks,
	useMe,
	useMessages,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
	CodingRailActions,
	type CodingRailSection,
	type RailAction,
	type RailRow,
} from "@earendil-works/pi-roam/v1/web/coding";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, useLayoutEffect, useState } from "react";
import { openArchive, openForMachine } from "./archive-sheet.tsx";
import { Keep } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Calls, useCalls, usePageTarget, useRead } from "./on-page.ts";
import type { Done } from "./own.ts";
import { tidyPlugin } from "./plugin.ts";
import styles from "./tidy.module.css";

/** Below the tree (50) and the machines, right above Pi's own Archive (90). */
export const DONE_SECTION: CodingRailSection = {
	slot: "body",
	part: tidyPlugin.id("done"),
	order: 88,
	component: DoneSection,
};

/** How many show before the page has the rest. */
const SHOWN = 8;

/** Whether this repository's Machines sidebar ends its lists with the archived sessions: then this row goes. */
const HasArchived = plugin("edgardo.machines").registry<boolean, boolean>("has-archived", { version: 1 });

/** The page's address, for the menus that lead there: they are no components. */
let pageNow: Target | undefined;

function DoneSection() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = usePageTarget();
	const me = useMe();
	const { calls } = useCalls();
	const [open, setOpen] = useState(false);
	const covered = useRegistry(HasArchived) ?? false;
	useLayoutEffect(() => {
		pageNow = page;
	}, [page]);
	const read = useRead("rail", (mine, ctx) => mine.history({ limit: SHOWN, archived: true, batch: null }, ctx));
	if (page === undefined || me?.kind !== "person" || read.kind !== "ready") return null;
	const { rows, count } = read.value;
	const all = links.href(page, { kind: "piece", piece: [] });
	const only = page.kind === "thing" ? <OnlyHere thing={page.thing} /> : null;
	if (covered) return only;
	if (count === 0)
		return (
			<>
				{only}
				<a className={styles.rail} data-tidy-rail="empty" href={all}>
					<ArchiveIcon />
					<span className={styles.railName}>{t("title")}</span>
				</a>
			</>
		);
	return (
		<div data-tidy-rail={open ? "open" : "folded"}>
			{only}
			<Button
				aria-expanded={open}
				className={styles.rail}
				data-tidy-done={count}
				hierarchy="tertiary"
				onClick={() => setOpen(!open)}
			>
				<ArchiveIcon />
				<span className={styles.railName}>{t("done", String(count))}</span>
				<KeyboardArrowDownIcon />
			</Button>
			{open ? (
				<>
					{rows.map((row) => (
						<Archived calls={calls} key={`${row.session}:${row.at}`} row={row} />
					))}
					<a className={`${styles.railItem} ${styles.railAll}`} data-tidy-all="" href={all}>
						{t("all")}
					</a>
				</>
			) : null}
		</div>
	);
}

/**
 * Pi's tree lists every thing that has a page, so this plugin's would stand in the sidebar twice. Its row there goes while
 * this section shows; should Pi name its rows otherwise, it is simply back.
 */
function OnlyHere({ thing }: { readonly thing: string }) {
	useLayoutEffect(() => {
		// The page's policy lets no plugin write a style element.
		const sheet = new CSSStyleSheet();
		sheet.insertRule(`[data-coding-places] [data-coding-item="${CSS.escape(thing)}"] { display: none; }`);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [thing]);
	return null;
}

/** An archived session: Pi can't show one, so a press restores it and opens it. */
function Archived({ row, calls }: { readonly row: Done; readonly calls: Calls | undefined }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const action = useAction();
	const { session, name, at } = row;
	const restore = async () => {
		if (calls === undefined) return;
		const done = await action.run((ctx) => calls.restore({ kind: "sessions", sessions: [session] }, ctx));
		if (done.kind === "done" && done.value.restored.length > 0)
			// Cast: a session is a workspace, by the same id.
			links.open({ kind: "workspace", workspace: session as string as WorkspaceId });
	};
	const refused = action.error;
	return (
		<>
			<Button
				aria-description={t("restores")}
				className={styles.railItem}
				data-tidy-archived={session}
				hierarchy="tertiary"
				onClick={() => void restore()}
				pending={action.pending}
				title={t("restores")}
			>
				<span className={styles.railName}>{name}</span>
				<TimeAgo at={at} className={styles.time} />
			</Button>
			<ErrorLine text={refused} />
		</>
	);
}

const isKept = (row: RailRow): boolean =>
	row.kind === "workspace" && row.presence.kind === "present" && row.presence.marks[Keep.name] === true;
const isSession = (row: RailRow): boolean =>
	row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name && row.presence.kind === "present";

/** An item of a machine's menu in this repository's Machines sidebar, known by its registry's name alone. */
type MachineAction = {
	readonly id: string;
	readonly title: ReturnType<typeof messages.message>;
	readonly icon?: ComponentType;
	readonly order: number;
	readonly run: (at: { readonly machine: string; readonly sessions: readonly SessionId[] }) => void;
};
const MachineActions = plugin("edgardo.machines").registry<readonly MachineAction[], readonly MachineAction[]>(
	"machine-actions",
	{ version: 1 },
);

/** An item of the menus of that sidebar's Projects and Chats, and below their older sessions. */
type SectionAction = {
	readonly id: string;
	readonly title: ReturnType<typeof messages.message>;
	readonly icon?: ComponentType;
	readonly order: number;
	readonly sections: readonly ("projects" | "chats")[];
	readonly older?: boolean;
	readonly run: (at: { readonly sessions: readonly SessionId[] }, links: Pick<Links, "open">) => void;
};
const SectionActions = plugin("edgardo.machines").registry<readonly SectionAction[], readonly SectionAction[]>(
	"section-actions",
	{ version: 1 },
);

export function menuItems(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, tidyPlugin.id("menu"), (self) => {
		const marks = self.get(MyMarks, {});
		const keep = (value: boolean): RailAction => ({
			id: tidyPlugin.id(value ? "keep" : "unkeep"),
			title: messages.message(value ? "keep" : "unkeep"),
			order: 80,
			icon: LockIcon,
			appliesTo: (row) => isSession(row) && isKept(row) !== value,
			run: async ({ workspace }, ctx) => {
				await marks.set({ workspace, row: workspace, mark: Keep.name, value }, ctx);
			},
		});
		self.contribute(CodingRailActions, [
			{
				id: tidyPlugin.id("archive"),
				title: messages.message("archiveMenu"),
				order: 80,
				icon: ArchiveIcon,
				appliesTo: (row) =>
					row.kind === "workspace" && row.workspaceKind === Project.name && row.presence.kind === "present",
				run: async (row) => openArchive({ kind: "place", place: row.workspace }),
			},
			keep(true),
			keep(false),
		]);
		self.contribute(SectionActions, [
			{
				id: tidyPlugin.id("archive-chats"),
				title: messages.message("archiveMenu"),
				icon: ArchiveIcon,
				order: 80,
				sections: ["chats"],
				run: ({ sessions }) => openForMachine("chats", sessions),
			},
			{
				id: tidyPlugin.id("page"),
				title: messages.message("all"),
				icon: HistoryIcon,
				order: 81,
				sections: ["projects", "chats"],
				older: true,
				run: (_at, links) => {
					if (pageNow !== undefined) links.open(pageNow);
				},
			},
		]);
		self.contribute(MachineActions, [
			{
				id: tidyPlugin.id("archive-machine"),
				title: messages.message("archiveMenu"),
				icon: ArchiveIcon,
				order: 80,
				run: ({ machine, sessions }) =>
					openForMachine(
						machine,
						sessions.map((each) => sessionOf(each as never)),
					),
			},
		]);
	});
}
