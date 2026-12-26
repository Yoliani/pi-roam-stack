// A captain's own screen: its chat, the coding app's whole session frame, under its face, name and line, its crew at
// work, its goals, its crew limit and its documents. While that chat is archived or gone, the way back to one.

import { Button, ButtonLink, Dropdown, Heading, Text } from "@earendil-works/elanor-react";
import { compareNames, idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ErrorLine,
	KeyboardArrowDownIcon,
	Menu,
	SheetFrame,
	useAction,
	useArchived,
	useLinks,
	useMessages,
	usePopup,
	useSheet,
	useThing,
	useThings,
	useWorkspace,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { type CSSProperties, useCallback, useEffect } from "react";
import { ChosenAccess } from "./access-form.tsx";
import { BudgetLine } from "./budget.tsx";
import styles from "./captains.module.css";
import { CaptainChat, OpenGoals } from "./composer.tsx";
import { CrewKind, LIMIT_MAX } from "./contract.ts";
import { FacePicker } from "./face-picker.tsx";
import { GoalButton, GoalSheet } from "./goal-sheet.tsx";
import { openIn } from "./goals.ts";
import { messages } from "./messages.ts";
import { useCaptain, workingIn } from "./on-page.ts";

export function CaptainScreen({ workspace }: WorkspaceViewProps) {
	const { t } = useMessages(messages);
	const captain = useCaptain(workspace);
	const crew = useCrewThing(workspace);
	const sheet = useSheet();
	const openGoals = useCallback(() => sheet.open("goals"), [sheet]);
	if (captain === undefined) return null;
	const working = workingIn(captain.crew);
	const spent = crew?.data.spent;
	const { running } = openIn(crew?.data.goals ?? []);
	return (
		<div className={styles.screen} data-captain-screen={workspace}>
			<header className={styles.strip}>
				<HeaderFace chosen={captain.chosen} crew={crew} face={captain.face} />
				<div className={styles.title}>
					<Heading level={2} size={6}>
						{captain.name}
					</Heading>
					<Text className={styles.about}>
						{[
							captain.about,
							working === 0 ? "" : t("working", working),
							// Without a price there is no sum to show: the goals say so.
							spent === undefined || spent.dollars === 0 ? "" : t("crewSpent", spent.dollars),
						]
							.filter((words) => words !== "")
							.join(" · ")}
					</Text>
				</div>
				<GoalButton crew={crew} onOpen={openGoals} />
				<CrewLimit crew={crew} />
				<Documents captain={workspace} crew={crew} />
			</header>
			{running === undefined || running.terms.budget === null ? null : (
				<BudgetLine captain={workspace} goal={running} />
			)}
			{crew !== undefined && sheet.isOpen("goals") ? (
				<GoalSheet captain={workspace} crew={crew} onClose={sheet.close} />
			) : null}
			{crew?.can.edit === undefined ? null : (
				<ChosenAccess captain={captain} crew={crew} edit={crew.can.edit} key={workspace} />
			)}
			{captain.session === null ? (
				<Text>{t("starting")}</Text>
			) : captain.chat === undefined ? (
				<ChatAway captain={workspace} chat={captain.session} crew={crew} />
			) : (
				<div className={styles.chat} style={{ "--captain-face": `url("${captain.face}")` } as CSSProperties}>
					<CaptainChat value={captain}>
						<OpenGoals value={crew?.can.edit === undefined ? undefined : openGoals}>
							<SessionFrame session={captain.session} />
						</OpenGoals>
					</CaptainChat>
				</div>
			)}
		</div>
	);
}

const READ = ["limit", "files", "goals", "spent"] as const;

/** The hold on captain `captain`'s crew thing, its limit, documents, goals and spending read; `undefined` until it is there. */
export function useCrewThing(captain: WorkspaceId) {
	const things = useThings(captain, { kind: CrewKind, from: "here" });
	const crew = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, captain, crew === undefined ? undefined : idOf(CrewKind, crew), READ);
	return hold.kind === "ready" ? hold.held : undefined;
}

type HeldCrew = { readonly crew: ReturnType<typeof useCrewThing> };

const NO_READ = [] as const;

/** In the chat's place while the captain's `chat` is not there: archived, to restore; else gone, to start a new one. */
function ChatAway({ captain, chat, crew }: HeldCrew & { readonly captain: WorkspaceId; readonly chat: SessionId }) {
	const { t } = useMessages(messages);
	const list = useArchived(captain, { screen: CodingApp });
	const hold = useWorkspace(captain, NO_READ);
	const place = hold.kind === "ready" ? hold.held : undefined;
	const move = place?.can.move;
	const edit = crew?.can.edit;
	const restore = useAction(place);
	const renew = useAction(crew);
	const { overlap, pending, error } = useAction();
	const archived = list.kind === "ready" && list.rows.some((row) => row.workspace === chat);
	// Read to its end before the chat is called gone; a page that failed stands as an error instead.
	const more = list.kind === "ready" && !archived && list.moreAfter && error === undefined ? list.more : undefined;
	useEffect(() => {
		if (more !== undefined && !pending) void overlap(more);
	}, [more, pending, overlap]);
	if (list.kind === "failed" || error !== undefined)
		return <ErrorLine text={error ?? (list as { error: string }).error} />;
	if (list.kind !== "ready" || more !== undefined) return null;
	if (archived)
		return (
			<div className={styles.away} data-captain-away="archived">
				<Text>{t("chatArchived")}</Text>
				{move === undefined ? null : (
					<Button
						hierarchy="secondary"
						onClick={() =>
							void restore.run((ctx) => move.archiveWorkspace({ workspace: chat, archived: false }, ctx))
						}
						pending={restore.pending}
					>
						{t("restoreChat")}
					</Button>
				)}
				<ErrorLine text={restore.error} />
			</div>
		);
	return (
		<div className={styles.away} data-captain-away="gone">
			<Text>{t("noChat")}</Text>
			{edit === undefined ? null : (
				<Button
					hierarchy="secondary"
					onClick={() => void renew.run((ctx) => edit.newChat({}, ctx))}
					pending={renew.pending}
				>
					{t("newChat")}
				</Button>
			)}
			<ErrorLine text={renew.error} />
		</div>
	);
}

/** The captain's face; for a person who may change it, a press opens the faces. */
function HeaderFace({ crew, face, chosen }: HeldCrew & { readonly face: string; readonly chosen: string }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(crew);
	const edit = crew?.can.edit;
	const picture = <img alt="" className={styles.face} src={face} />;
	if (edit === undefined) return picture;
	return (
		<>
			<button
				aria-label={t("changeFace")}
				className={styles.pick}
				data-captain-face=""
				onClick={() => sheet.open("face")}
				type="button"
			>
				{picture}
			</button>
			{sheet.isOpen("face") ? (
				<SheetFrame onClose={sheet.close} title={t("changeFace")}>
					<FacePicker
						// Never disabled while a pick is saved: the keyboard would lose its place. The newest pick wins.
						disabled={false}
						onPick={(picked) => void action.overlap((ctx) => edit.setFace({ face: picked }, ctx))}
						value={chosen}
					/>
					<ErrorLine text={action.error} />
				</SheetFrame>
			) : null}
		</>
	);
}

const LIMITS = Array.from({ length: LIMIT_MAX }, (_, index) => ({ value: index + 1, label: String(index + 1) }));

/** How many of the crew may work at once, for a person who may change it. */
function CrewLimit({ crew }: HeldCrew) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const action = useAction(crew);
	const edit = crew?.can.edit;
	if (crew === undefined || edit === undefined) return null;
	const { limit } = crew.data;
	return (
		<>
			<Dropdown.Root<number>
				items={LIMITS}
				onOpenChange={popup.onOpenChange}
				onValueChange={(next) => {
					if (next !== null && next !== limit) void action.run((ctx) => edit.setLimit({ limit: next }, ctx));
				}}
				open={popup.open}
				readOnly={action.pending}
				value={limit}
			>
				<Dropdown.Trigger data-captain-limit={limit} density="compact" variant="ghost">
					<Dropdown.Prefix>{t("crewLimit")}</Dropdown.Prefix>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner align="end">
						<Dropdown.Popup>
							<Dropdown.List>
								{LIMITS.map(({ value, label }) => (
									<Dropdown.Item data-captain-limit-item={value} key={value} value={value}>
										<Dropdown.ItemText>{label}</Dropdown.ItemText>
										<Dropdown.ItemIndicator />
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The captain's documents, linked in this order. */
const OWN = ["plan", "rules", "crewRules"] as const;

/** Links to the captain's own documents, and a menu of any others left in its place, by name. */
function Documents({ captain, crew }: HeldCrew & { readonly captain: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const popup = usePopup();
	const things = useThings(captain, { kind: DocumentKind, from: "here" });
	if (things.kind !== "ready" || crew === undefined) return null;
	const { files } = crew.data;
	const own = OWN.map((file) => things.rows.find(({ thing }) => thing === files?.[file])).filter(
		(row) => row !== undefined,
	);
	const others = things.rows.filter((row) => !own.includes(row)).sort(compareNames);
	const hrefOf = ({ thing }: (typeof things.rows)[number]) => links.href({ kind: "thing", workspace: captain, thing });
	return (
		<>
			{own.map((row) => (
				<ButtonLink
					data-captain-document=""
					density="compact"
					hierarchy="tertiary"
					href={hrefOf(row)}
					key={row.thing}
				>
					{row.name}
				</ButtonLink>
			))}
			{others.length === 0 ? null : (
				<Menu.Root popup={popup}>
					<Menu.Trigger
						aria-label={t("moreDocuments")}
						data-captain-documents=""
						render={<Button density="compact" hierarchy="tertiary" iconEnd={<KeyboardArrowDownIcon />} />}
					>
						{t("more")}
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								{others.map((row) => (
									<Menu.LinkItem closeOnClick href={hrefOf(row)} key={row.thing}>
										{row.name}
									</Menu.LinkItem>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			)}
		</>
	);
}
