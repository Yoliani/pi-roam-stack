// A captain's crew on a card beside its chat: who waits for the person, what failed, what works and what is done. It is a
// view of the chat's area like any other, so the person sizes, moves and closes it there. Nothing opens it but the
// person, with Crew at the top of the captain's screen; Pi keeps the area, so it is there again until they close it.

import { Button, Text } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import {
	ErrorLine,
	plugin,
	SmartToyIcon,
	SwitchRow,
	useAction,
	useHeld,
	useLinks,
	useLocate,
	useMessages,
	useMessageText,
	useNarrowViewport,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { type PreferenceControlProps, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type RowStatus, reasonOf, SessionMark, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type SidePartProps, sidePart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	createContext,
	type ReactNode,
	use,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Board, Claims, Overlaps, useBoard } from "./board-card.tsx";
import styles from "./captains.module.css";
import { type BoardNow, Captain, type ProofLine } from "./contract.ts";
import { Checks, useChecks } from "./crew-checks.tsx";
import { messages } from "./messages.ts";
import { type CaptainNow, crewInGroups, type SessionRow, statusOf, useCaptain } from "./on-page.ts";
import { captainsPlugin } from "./plugin.ts";
import { CrewCardOffered } from "./preferences.ts";
import { type OpenRequest, useAsked } from "./requests.ts";

/** The card, a view of a captain's chat's area. */
const CrewCardPane = plugin(captainsPlugin.name).sidePart<undefined>("crew-card");

/** The card's own icon: the area's list of views tells a view by its icon alone. */
function CrewCardIcon() {
	return <SmartToyIcon />;
}

export const crewCardPart = sidePart({
	token: CrewCardPane,
	title: messages.message("crew"),
	icon: CrewCardIcon,
	component: CrewCard,
	// Not in every session's "+": only a captain has a crew.
	opens: "open",
	keepMounted: true,
});

const NO_READ = [] as const;

/** Whether captains offer the card; `undefined` until it is known. */
function useOffered(): boolean | undefined {
	const known = useHeld(MyPreferences, { key: CrewCardOffered.name }, NO_READ).kind === "ready";
	const [offered] = usePreference(CrewCardOffered);
	return known ? offered : undefined;
}

/** How many finished sessions show until the person asks for all. */
const DONE_SHOWN = 5;

function CrewCard({ session }: SidePartProps<undefined>) {
	const offered = useOffered();
	const tabs = useSessionTabs();
	const latest = useRef(tabs);
	useLayoutEffect(() => {
		latest.current = tabs;
	});
	// Switched off, also on another device: the card goes from where it stands.
	useEffect(() => {
		const now = latest.current;
		if (offered === false) now?.close(cardsIn(now));
	}, [offered]);
	const located = useLocate(
		// Cast: a session is a workspace; the area names it by its session's id.
		useMemo(() => ({ kind: "workspace", workspace: session as unknown as WorkspaceId }) as const, [session]),
	);
	const place = located.kind === "ready" ? located.path.at(-2) : undefined;
	return place?.kind === Captain.name ? <CrewOf captain={place.workspace} /> : null;
}

function CrewOf({ captain }: { readonly captain: WorkspaceId }) {
	const now = useCaptain(captain);
	return now === undefined ? null : <Groups captain={now} place={captain} />;
}

function Groups({ captain, place }: { readonly captain: CaptainNow; readonly place: WorkspaceId }) {
	const { t } = useMessages(messages);
	const { asked } = useAsked();
	const checks = useChecks(place);
	const here = useBoard(place);
	const board = here === "failed" ? undefined : here?.now;
	const [all, setAll] = useState(false);
	const tabs = useSessionTabs();
	const showChat = () => {
		const chat = tabs?.views.find(({ kind }) => kind === "transcript");
		if (chat !== undefined) tabs?.show(chat.pane);
	};
	const { needsYou, failed, working, done } = crewInGroups(captain.crew, asked);
	const own = captain.chat === undefined ? undefined : asked.get(captain.chat.workspace);
	const hidden = done.length - DONE_SHOWN;
	if (captain.crew.length === 0 && own === undefined)
		return (
			<div className={styles.card} data-captain-card="">
				<Text className={styles.about}>{t("noCrew")}</Text>
			</div>
		);
	return (
		<div className={styles.card} data-captain-card="">
			<Group count={needsYou.length + (own === undefined ? 0 : 1)} name="needsYou" title={t("needsYou")}>
				{own === undefined ? null : (
					// Its own question is answered in its chat, which a phone shows in the card's place.
					<li>
						<button className={styles.member} data-captain-own="" onClick={showChat} type="button">
							<span className={styles.memberName}>{captain.name}</span>
							<Question asks={own} />
						</button>
					</li>
				)}
				{needsYou.map((row) => (
					<Member
						asks={asked.get(row.workspace)}
						board={board}
						checks={checks.get(row.workspace)}
						key={row.workspace}
						row={row}
					/>
				))}
			</Group>
			{board === undefined ? null : <Overlaps board={board} />}
			<Group count={failed.length} name="failed" title={t("cardFailed")}>
				{failed.map((row) => (
					<Member board={board} checks={checks.get(row.workspace)} key={row.workspace} row={row} />
				))}
			</Group>
			<Group count={working.length} name="working" title={t("cardWorking")}>
				{working.map((row) => (
					<Member board={board} checks={checks.get(row.workspace)} key={row.workspace} row={row} />
				))}
			</Group>
			<Group count={done.length} name="done" title={t("cardDone")}>
				{(all ? done : done.slice(0, DONE_SHOWN)).map((row) => (
					<Member board={board} checks={checks.get(row.workspace)} key={row.workspace} row={row} />
				))}
			</Group>
			{hidden > 0 ? (
				<Button aria-expanded={all} className={styles.cardMore} hierarchy="tertiary" onClick={() => setAll(!all)}>
					{all ? t("showFewer") : t("showAllDone", done.length)}
				</Button>
			) : null}
			{here === "failed" ? <ErrorLine text={t("boardAway")} /> : here === undefined ? null : <Board board={here} />}
		</div>
	);
}

/** One group under its heading; nothing without sessions. */
function Group({
	name,
	title,
	count,
	children,
}: {
	readonly name: string;
	readonly title: string;
	readonly count: number;
	readonly children: ReactNode;
}) {
	const label = useId();
	if (count === 0) return null;
	return (
		<section aria-labelledby={label} data-captain-group={name}>
			<h3 className={styles.cardTitle} id={label}>
				{title} <span>{count}</span>
			</h3>
			<ul className={styles.members}>{children}</ul>
		</section>
	);
}

/** A session of the crew, a link to it: its name, its status or how long it rests, and what it asks; under it its checks. */
function Member({
	row,
	asks,
	checks,
	board,
}: {
	readonly row: SessionRow;
	readonly asks?: readonly OpenRequest[] | undefined;
	readonly checks: ProofLine | undefined;
	readonly board: BoardNow | undefined;
}) {
	const links = useLinks();
	const status = statusOf(row);
	return (
		<li>
			<a
				className={styles.member}
				data-captain-member={row.workspace}
				href={links.href({ kind: "workspace", workspace: row.workspace })}
			>
				<span className={styles.memberName}>{row.name}</span>
				<span className={styles.memberEnd}>
					{status === "idle" ? (
						<TimeAgo at={row.presence.touchedAt} />
					) : (
						<SessionMark reason={reasonOf(row.presence as RowStatus)} status={status} />
					)}
				</span>
				{asks === undefined ? null : <Question asks={asks} />}
			</a>
			<Claims board={board} session={row.workspace} />
			<Checks line={checks} row={row} />
		</li>
	);
}

/** What waits for an answer, in its own words, and how many more do. */
function Question({ asks }: { readonly asks: readonly OpenRequest[] }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const words = asks[0]?.words;
	return (
		<span className={styles.memberAsks}>
			{words === undefined ? t("waiting") : typeof words === "string" ? words : text(words)}
			{asks.length > 1 ? ` +${asks.length - 1}` : ""}
		</span>
	);
}

type Tabs = NonNullable<ReturnType<typeof useSessionTabs>>;
const cardsIn = (tabs: Tabs) => tabs.views.filter(({ icon }) => icon === CrewCardIcon).map(({ pane }) => pane);

/** The card in the captain's chat: whether it is open, and what opens or closes it. */
export type CardNow = { readonly open: boolean; readonly toggle: () => void };

/** Takes the card's state out of the chat's area, for the captain's screen around it. */
export const CardTold = createContext<(card: CardNow | undefined) => void>(() => {});

/** Tells the captain's screen about the card, from inside its chat's area. Draws nothing. */
export function TellCard({ session }: { readonly session: SessionId }) {
	const tell = use(CardTold);
	const offered = useOffered() === true;
	const tabs = useSessionTabs();
	const side = useSessionSide();
	const narrow = useNarrowViewport();
	const toggle = () => {
		if (tabs === undefined || side === undefined) return;
		const cards = cardsIn(tabs);
		if (cards.length > 0) return tabs.close(cards);
		// Beside the chat the person goes on writing; on a phone one view shows at a time. A view in front of the place it
		// opens in would hide it: then it is shown.
		const beside = !narrow && tabs.views.find(({ shown }) => shown)?.kind === "transcript";
		side.open(CrewCardPane, undefined, beside ? { focus: false } : {});
	};
	const latest = useRef(toggle);
	useLayoutEffect(() => {
		latest.current = toggle;
	});
	const there = offered && tabs !== undefined && side !== undefined;
	const open = tabs !== undefined && cardsIn(tabs).length > 0;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another chat is another area
	useEffect(() => {
		if (!there) return;
		tell({ open, toggle: () => latest.current() });
		return () => tell(undefined);
	}, [tell, there, open, session]);
	return null;
}

/** Crew, at the top of a captain's screen: opens and closes the card. */
export function CardButton({ card }: { readonly card: CardNow | undefined }) {
	const { t } = useMessages(messages);
	if (card === undefined) return null;
	return (
		<Button
			aria-pressed={card.open}
			className={styles.cardButton}
			data-captain-card-button=""
			density="compact"
			hierarchy="tertiary"
			onClick={card.toggle}
			title={t(card.open ? "closeCard" : "openCard")}
		>
			{t("crew")}
		</Button>
	);
}

/** The same behind a phone's dots. */
export function CardRow({ card, onChoose }: { readonly card: CardNow | undefined; readonly onChoose: () => void }) {
	const { t } = useMessages(messages);
	if (card === undefined) return null;
	return (
		<ValueRow
			data={{ "data-captain-card-row": "" }}
			label={t(card.open ? "closeCard" : "openCard")}
			onChoose={() => {
				onChoose();
				card.toggle();
			}}
		/>
	);
}

/** Whether captains offer the card at all, a row of the person's Preferences. */
export function CrewCardRow({ label, description }: PreferenceControlProps) {
	const [offered, set] = usePreference(CrewCardOffered);
	const action = useAction();
	return (
		<>
			<SwitchRow
				checked={offered}
				data={{ "data-captain-card-switch": "" }}
				description={description}
				label={label}
				onChange={(next) => void action.overlap((ctx) => set(next, ctx))}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}
