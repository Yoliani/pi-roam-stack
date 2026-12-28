// A captain's own screen: its chat, the coding app's whole session frame, under its face, name and line, its crew at
// work, its goals, its crew limit, its documents and what lives in its chat: one low row, on a phone with most of it in
// a sheet. While that chat is archived or gone, the way back to one.

import { Button, ButtonLink, Dropdown, Heading, IconButton, Text } from "@earendil-works/elanor-react";
import { compareNames, idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ErrorLine,
	HereRows,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	PickRow,
	Popover,
	RowHeading,
	RowList,
	SheetFrame,
	useAction,
	useArchived,
	useLinks,
	useManagedThings,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
	type ViewHost,
	ViewHostProvider,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChosenAccess } from "./access-form.tsx";
import { BudgetLine } from "./budget.tsx";
import styles from "./captains.module.css";
import { CaptainChat, ChatSide, OpenGoals } from "./composer.tsx";
import { CrewKind, LIMIT_MAX } from "./contract.ts";
import { CardButton, type CardNow, CardRow, CardTold } from "./crew-card.tsx";
import { FacePicker } from "./face-picker.tsx";
import { GoalButton, GoalSheet } from "./goal-sheet.tsx";
import { openIn } from "./goals.ts";
import { messages } from "./messages.ts";
import { useCaptain, workingIn } from "./on-page.ts";

export function CaptainScreen({ workspace }: WorkspaceViewProps) {
	const { t } = useMessages(messages);
	const captain = useCaptain(workspace);
	const crew = useCrewThing(workspace);
	const narrow = useNarrowViewport();
	const side = useRef<SessionSide>(undefined);
	const [card, setCard] = useState<CardNow>();
	const sheet = useSheet();
	const openGoals = useCallback(() => sheet.open("goals"), [sheet]);
	if (captain === undefined) return null;
	const working = workingIn(captain.crew);
	const spent = crew?.data.spent;
	const { running } = openIn(crew?.data.goals ?? []);
	// What changes comes first: the line is cut at its end.
	const line = [
		working === 0 ? "" : t("working", working),
		// Without a price there is no sum to show: the goals say so.
		spent === undefined || spent.dollars === 0 ? "" : t("crewSpent", spent.dollars),
		captain.about,
	]
		.filter((words) => words !== "")
		.join(" · ");
	const chat = captain.chat === undefined ? undefined : (captain.session ?? undefined);
	const face = <HeaderFace chosen={captain.chosen} crew={crew} face={captain.face} />;
	const name = (
		<Heading level={2} size={6}>
			{captain.name}
		</Heading>
	);
	return (
		<div className={styles.screen} data-captain-screen={workspace}>
			{narrow ? (
				<header className={styles.phoneStrip}>
					{face}
					<div className={styles.phoneTitle}>
						{name}
						<Text className={styles.about} data-captain-line="">
							{line}
						</Text>
					</div>
					<GoalButton crew={crew} onOpen={openGoals} />
					<More
						captain={workspace}
						card={card}
						chat={chat}
						crew={crew}
						line={line}
						name={captain.name}
						side={side}
					/>
				</header>
			) : (
				<header className={styles.strip}>
					{face}
					<div className={styles.title}>
						{name}
						<WholeLine line={line} />
					</div>
					<GoalButton crew={crew} onOpen={openGoals} />
					<CardButton card={card} />
					<CrewLimit crew={crew} />
					<Documents captain={workspace} crew={crew} />
					{chat === undefined ? null : <ThingsMenu chat={chat} side={side} />}
				</header>
			)}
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
					<ChatSide value={side}>
						<CaptainChat value={captain}>
							<OpenGoals value={crew?.can.edit === undefined ? undefined : openGoals}>
								<CardTold value={setCard}>
									<SessionFrame session={captain.session} />
								</CardTold>
							</OpenGoals>
						</CaptainChat>
					</ChatSide>
				</div>
			)}
		</div>
	);
}

const READ = ["limit", "files", "decisions", "goals", "spent"] as const;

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

/** The line under a captain's name, cut to one; a press shows all of it. */
function WholeLine({ line }: { readonly line: string }) {
	const popup = usePopup();
	if (line === "") return null;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger className={styles.wholeLine} data-captain-line="" title={line}>
				{line}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup className={styles.wholeLinePopup}>{line}</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The captain's documents, linked in this order. */
const OWN = ["plan", "decisions", "rules", "crewRules"] as const;

/** The documents in captain `captain`'s place: its own in their order, then any others by name. */
function useDocuments(captain: WorkspaceId, crew: HeldCrew["crew"]) {
	const links = useLinks();
	const things = useThings(captain, { kind: DocumentKind, from: "here" });
	if (things.kind !== "ready" || crew === undefined) return undefined;
	const files = { ...crew.data.files, decisions: crew.data.decisions };
	const own = OWN.map((file) => things.rows.find(({ thing }) => thing === files[file])).filter(
		(row) => row !== undefined,
	);
	const others = things.rows.filter((row) => !own.includes(row)).sort(compareNames);
	const hrefOf = ({ thing }: (typeof things.rows)[number]) => links.href({ kind: "thing", workspace: captain, thing });
	return { own, others, hrefOf };
}

/** On a phone, behind one control: the whole line under the captain's name, its crew limit and its documents. */
function More({
	captain,
	card,
	crew,
	chat,
	side,
	name,
	line,
}: HeldCrew & {
	readonly captain: WorkspaceId;
	readonly card: CardNow | undefined;
	readonly chat: SessionId | undefined;
	readonly side: { readonly current: SessionSide | undefined };
	readonly name: string;
	readonly line: string;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(crew);
	const documents = useDocuments(captain, crew);
	const edit = crew?.can.edit;
	const open = sheet.isOpen("more");
	return (
		<>
			<IconButton
				aria-label={t("moreOfCaptain")}
				className={styles.more}
				data-captain-more=""
				hierarchy="tertiary"
				onClick={() => sheet.open("more")}
			>
				<MoreHorizIcon />
			</IconButton>
			{open ? (
				<SheetFrame onClose={sheet.close} title={name}>
					<div className={styles.sheet}>
						{line === "" ? null : <Text className={styles.about}>{line}</Text>}
						<RowList>
							<CardRow card={card} onChoose={sheet.close} />
							{crew === undefined || edit === undefined ? null : (
								<PickRow
									data={{ "data-captain-limit": String(crew.data.limit) }}
									description={t("crewLimitHint")}
									label={t("crewLimit")}
									onPick={(next) => {
										if (Number(next) !== crew.data.limit)
											void action.overlap((ctx) => edit.setLimit({ limit: Number(next) }, ctx));
									}}
									options={LIMITS.map(({ label }) => ({ value: label, label }))}
									value={String(crew.data.limit)}
								/>
							)}
							{documents === undefined
								? null
								: [...documents.own, ...documents.others].map((row) => (
										<ValueRow href={documents.hrefOf(row)} key={row.thing} label={row.name} />
									))}
						</RowList>
						<ErrorLine text={action.error} />
						{chat === undefined ? null : <ChatThings chat={chat} onOpen={sheet.close} side={side} />}
					</div>
				</SheetFrame>
			) : action.error === undefined ? null : (
				// Refused after the sheet was closed: it stays to be read.
				<div className={styles.phoneError}>
					<ErrorLine text={action.error} />
				</div>
			)}
		</>
	);
}

const HERE = { from: "here" } as const;

/** What lives in chat `chat` but its fixed parts, or why it can't be listed. */
function useChatThings(chat: SessionId) {
	const things = useManagedThings(chat, HERE);
	return {
		rows: things.kind === "ready" ? things.rows.filter((row) => !row.fixed) : [],
		error: things.kind === "failed" ? things.error : undefined,
	};
}

/** `ChatThings` behind one control of the header, which says how many there are. */
function ThingsMenu({
	chat,
	side,
}: {
	readonly chat: SessionId;
	readonly side: { readonly current: SessionSide | undefined };
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { rows, error } = useChatThings(chat);
	if (rows.length === 0 && error === undefined) return null;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				data-captain-things-menu={rows.length}
				render={
					<Button
						className={styles.quiet}
						density="compact"
						hierarchy="tertiary"
						iconEnd={<KeyboardArrowDownIcon />}
					/>
				}
			>
				{t("thingsCount", rows.length)}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup aria-label={t("chatThings")} className={styles.thingsPopup}>
						<ChatThings chat={chat} onOpen={() => popup.onOpenChange(false)} side={side} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/**
 * What lives in the captain's chat, as Pi's own "Things" lists it, which would take a row of its own above the chat: a
 * press opens one beside the chat, as there. Nothing while there is none.
 */
function ChatThings({
	chat,
	side,
	onOpen,
}: {
	readonly chat: SessionId;
	readonly side: { readonly current: SessionSide | undefined };
	readonly onOpen: () => void;
}) {
	const { t } = useMessages(messages);
	const { rows, error } = useChatThings(chat);
	const links = useLinks();
	const host = useMemo<ViewHost>(
		() => ({
			open: (target, to) => {
				const beside = side.current;
				onOpen();
				if (target.kind === "thing" && beside !== undefined) beside.open(target.thing);
				else links.open(target, to);
			},
		}),
		[side, onOpen, links],
	);
	if (error !== undefined) return <ErrorLine text={error} />;
	if (rows.length === 0) return null;
	return (
		<section data-captain-things={rows.length}>
			<RowHeading>{t("chatThings")}</RowHeading>
			<ViewHostProvider value={host}>
				<RowList>
					<HereRows rows={rows} tap="open" workspace={chat} />
				</RowList>
			</ViewHostProvider>
		</section>
	);
}

/** Links to the captain's own documents, and a menu of any others left in its place, by name. */
function Documents({ captain, crew }: HeldCrew & { readonly captain: WorkspaceId }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const documents = useDocuments(captain, crew);
	if (documents === undefined) return null;
	const { own, others, hrefOf } = documents;
	return (
		<>
			{own.map((row) => (
				<ButtonLink
					className={styles.quiet}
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
						render={
							<Button
								className={styles.quiet}
								density="compact"
								hierarchy="tertiary"
								iconEnd={<KeyboardArrowDownIcon />}
							/>
						}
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
