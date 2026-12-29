// A harness's own subagents beside Pi's: one chip in the same line as Pi's own summary, its list in the same popover above
// the message box, and a press that opens one in a tab. It looks as Pi's does and stands after it: Pi's is drawn as it is
// (`SubagentsBar`, whose props say only the session), and ours keeps the room Pi's chip takes.

import { Chip } from "@earendil-works/elanor-react";
import { type EpochMs, matchesWords, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Popover, SearchField, useHeld, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { HarnessLogo } from "../harness-footer.tsx";
import { HARNESSES, type HarnessId } from "../harnesses.ts";
import { messages } from "../messages.ts";
import { HarnessNow } from "./now.ts";
import styles from "./own.module.css";
import { HarnessOwn, isAtWork, type OwnAgent } from "./own.ts";
import { OwnPane } from "./own-pane.tsx";

type Chat = { readonly session: SessionId; readonly conversation: ConversationKey };

const AGENTS = ["agents"] as const;
const NOW = ["now"] as const;
const MAIN = ["main"] as const;
/** From how many on a name can be searched, as in Pi's list. */
const FILTER_FROM = 8;
/** Between Pi's chip and ours, in pixels. */
const GAP = 8;

/** The harness a chat works or worked on last; `undefined`: none, or not known yet. */
export function useOwnHarness(chat: Chat): HarnessId | undefined {
	const hold = useHeld(HarnessNow, chat, NOW);
	return hold.kind === "ready" ? hold.held.data.now.harness || undefined : undefined;
}

/** `Bar`, Pi's summary of its subagents, with that of the harness's own beside it. */
export function withOwn(Bar: ComponentType<{ readonly session: SessionId }>) {
	return function SubagentsBars({ session }: { readonly session: SessionId }) {
		const agent = useSessionAgent(session, MAIN);
		const main = agent.kind === "ready" ? agent.held.data.main : null;
		return (
			<div className={styles.bars}>
				<Bar session={session} />
				{main == null ? null : <OwnPill conversation={main} key={main} session={session} />}
			</div>
		);
	};
}

export function OwnPill({ session, conversation }: Chat) {
	const chat = useMemo(() => ({ session, conversation }), [session, conversation]);
	const hold = useHeld(HarnessOwn, chat, AGENTS);
	const harness = useOwnHarness(chat);
	const side = useSessionSide();
	const agents = hold.kind === "ready" ? hold.held.data.agents : undefined;
	if (agents === undefined || agents.length === 0 || harness === undefined || side === undefined) return null;
	return <Pill agents={agents} harness={harness} onOpen={(agent) => side.open(OwnPane, { conversation, agent })} />;
}

const isFailed = ({ state }: OwnAgent) => state === "failed";

function Pill({
	agents,
	harness,
	onOpen,
}: {
	readonly agents: readonly OwnAgent[];
	readonly harness: HarnessId;
	readonly onOpen: (agent: string) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { title } = HARNESSES[harness];
	const line = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const toTab = useRef(false);
	const running = agents.filter(isAtWork).length;
	const failed = agents.filter(isFailed).length;
	const words = running > 0 ? t("ownRunning", running) : String(agents.length);
	useRoomForPis(line, `${words} ${failed}`);
	const { onOpenChange } = popup;
	const open = useCallback(
		(agent: string) => {
			toTab.current = true;
			onOpenChange(false);
			onOpen(agent);
		},
		[onOpenChange, onOpen],
	);
	// A tab opened from the list has the focus, not the chip.
	const finalFocus = useCallback(() => {
		const isTab = toTab.current;
		toTab.current = false;
		return !isTab;
	}, []);
	return (
		// Pi draws this line only where a bar of its own is in it, by this mark.
		<div className={styles.bar} data-harness-own={agents.length} data-subagents-bar="" ref={line}>
			<Popover.Root popup={popup}>
				<Popover.Trigger
					render={
						<Chip.Root
							className={styles.summary}
							data-harness-own-pill={running > 0 ? "running" : "resting"}
							render={<button aria-label={t("ownLabel", title, words, failed)} type="button" />}
							variant="soft"
						/>
					}
				>
					<Chip.Icon>
						<WorkingMark working={running > 0} />
					</Chip.Icon>
					<Chip.Label>
						<span className={styles.title}>{title}</span>
						<span className={styles.logo}>
							<HarnessLogo harness={harness} />
						</span>
						<span className={styles.count}>{words}</span>
						{failed === 0 ? null : (
							<span className={styles.count} data-failed="">
								<span className={styles.long}>{t("ownFailed", failed)}</span>
								<span className={styles.brief}>{failed}</span>
							</span>
						)}
					</Chip.Label>
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner
						align="start"
						anchor={() =>
							line.current?.parentElement?.querySelector("[data-subagents-bar]:not([data-harness-own])") ??
							line.current
						}
						className={styles.place}
						collisionAvoidance={{ side: "none" }}
						side="top"
					>
						<Popover.Popup
							className={styles.tray}
							data-harness-own-list=""
							finalFocus={finalFocus}
							initialFocus={list}
							ref={list}
						>
							<Popover.Title className={styles.trayTitle}>{t("ownTitle", title)}</Popover.Title>
							<OwnList agents={agents} onOpen={open} />
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</div>
	);
}

/** Keeps ours after Pi's chip, whatever that says; in short where both don't fit in the one line there is. */
function useRoomForPis(line: React.RefObject<HTMLDivElement | null>, says: string): void {
	// biome-ignore lint/correctness/useExhaustiveDependencies: other words take another width.
	useLayoutEffect(() => {
		const own = line.current;
		const both = own?.parentElement;
		if (own == null || both == null) return;
		const place = () => {
			const pis = both.querySelector<HTMLElement>("[data-subagents-summary]");
			const from = both.getBoundingClientRect();
			// None: it starts where Pi's would.
			if (pis === null) own.style.removeProperty("--pis-room");
			else
				own.style.setProperty("--pis-room", `${Math.ceil(pis.getBoundingClientRect().right - from.left) + GAP}px`);
			own.dataset.short = "no";
			const chip = own.querySelector("[data-harness-own-pill]")?.getBoundingClientRect();
			const words = own.querySelector(`.${styles.title}`)?.parentElement;
			const isCut = words != null && words.scrollWidth > words.clientWidth + 1;
			own.dataset.short = isCut || (chip?.right ?? 0) > from.right + 1 ? "yes" : "no";
		};
		const sizes = new ResizeObserver(place);
		const watch = () => {
			sizes.disconnect();
			sizes.observe(both);
			const pis = both.querySelector("[data-subagents-summary]");
			if (pis !== null) sizes.observe(pis);
			place();
		};
		// Pi's comes with its first subagent and goes with its last.
		const comes = new MutationObserver(watch);
		comes.observe(both, { childList: true });
		watch();
		return () => {
			sizes.disconnect();
			comes.disconnect();
		};
	}, [line, says]);
}

type Group = "ownGroupFailed" | "ownGroupRunning" | "ownGroupDone";
const GROUPS: readonly Group[] = ["ownGroupFailed", "ownGroupRunning", "ownGroupDone"];
const groupOf = (agent: OwnAgent): Group =>
	isFailed(agent) ? "ownGroupFailed" : isAtWork(agent) ? "ownGroupRunning" : "ownGroupDone";

function OwnList({ agents, onOpen }: { readonly agents: readonly OwnAgent[]; readonly onOpen: (id: string) => void }) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const names = useMemo(() => new Map(agents.map((one) => [one.id, one.name])), [agents]);
	const found = useMemo(
		() => agents.filter(({ name, about }) => query === "" || matchesWords(`${name} ${about}`, query)).toReversed(),
		[agents, query],
	);
	const groups = GROUPS.map((group) => ({ group, rows: found.filter((one) => groupOf(one) === group) })).filter(
		({ rows }) => rows.length > 0,
	);
	return (
		<div className={styles.list}>
			{agents.length > FILTER_FROM ? (
				<SearchField
					data={{ "data-harness-own-filter": "" }}
					onChange={setQuery}
					placeholder={t("ownFilter")}
					value={query}
				/>
			) : null}
			<div className={styles.groups}>
				{groups.map(({ group, rows }) => (
					<section aria-label={t(group)} className={styles.group} data-harness-own-group={group} key={group}>
						{groups.length === 1 ? null : <div className={styles.groupHead}>{t(group)}</div>}
						<ul className={styles.rows}>
							{rows.map((one) => (
								<Row
									agent={one}
									key={one.id}
									onOpen={onOpen}
									under={one.parent === "" ? "" : names.get(one.parent) || t("ownUnnamed")}
								/>
							))}
						</ul>
					</section>
				))}
			</div>
		</div>
	);
}

const Row = memo(function Row({
	agent,
	under,
	onOpen,
}: {
	readonly agent: OwnAgent;
	/** The name of the one it is under; `""`: none. */
	readonly under: string;
	readonly onOpen: (id: string) => void;
}) {
	const { t } = useMessages(messages);
	const { id, name, about, model, state, error, since, until } = agent;
	const more = [under === "" ? "" : t("ownUnder", under), about, model].filter((one) => one !== "").join(" · ");
	const why = state === "failed" ? error || t("ownFailedOther") : state === "waits" ? t("ownWaits") : "";
	return (
		<li className={styles.row} data-harness-own-row={id} data-state={state}>
			<button className={styles.open} onClick={() => onOpen(id)} type="button">
				<span className={styles.name}>
					<span className={styles.cut}>{name || t("ownUnnamed")}</span>
					{more === "" ? null : <span className={styles.more}>{more}</span>}
				</span>
				<span className={styles.when}>
					{isAtWork(agent) ? <WorkingMark working /> : null}
					<TimeAgo at={(until || since) as EpochMs} />
				</span>
				{why === "" ? null : (
					<span className={styles.why} data-failed={state === "failed" ? "" : undefined}>
						{why}
					</span>
				)}
			</button>
		</li>
	);
});
