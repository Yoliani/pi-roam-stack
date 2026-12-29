// The tab of one of a harness's own subagents: what it was asked, what it did and said, as in a chat, live while it works.
// It is read here, not written to: the harness leads it, and the line where a message box would be says so.

import { Button, FileCard, IconButton, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ErrorLine,
	NotAvailable,
	OpenInFullIcon,
	type RouteShape,
	SmartToyIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
	type ItemCall,
	type SidePartProps,
	type SideTabNameProps,
	TranscriptColumn,
	TranscriptDock,
	useSessionSide,
	WorkingMark,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Entry } from "../contract.ts";
import { Line } from "../conversation-view.tsx";
import { HARNESSES } from "../harnesses.ts";
import { messages } from "../messages.ts";
import { harnessesWeb } from "../plugin-web.ts";
import { HarnessNow } from "./now.ts";
import styles from "./own.module.css";
import { HarnessOwn, HarnessOwnSteps, isAtWork, type OwnAgent } from "./own.ts";

export type OwnAt = { readonly conversation: ConversationKey; readonly agent: string };

export const OwnPane = harnessesWeb.sidePart<OwnAt>("own-agent");

export const ownRoute: RouteShape<OwnAt> = {
	parse: ([conversation, agent, ...inner]) =>
		conversation === undefined || !/^\d+$/.test(conversation) || agent === undefined || !/^a\d{1,9}$/.test(agent)
			? undefined
			: { value: { conversation: conversation as ConversationKey, agent }, inner },
	format: ({ conversation, agent }) => [conversation, agent],
};

const AGENTS = ["agents"] as const;
const ENTRIES = ["entries"] as const;
const NOW = ["now"] as const;
/** How near the end counts as at it, in pixels. */
const AT_END = 40;

function useOwn(session: SessionId, { conversation, agent }: OwnAt): OwnAgent | undefined {
	const at = useMemo(() => ({ session, conversation }), [session, conversation]);
	const hold = useHeld(HarnessOwn, at, AGENTS);
	return hold.kind === "ready" ? hold.held.data.agents.find(({ id }) => id === agent) : undefined;
}

export function OwnTabName({ session, value, onName }: SideTabNameProps<OwnAt>) {
	const { t } = useMessages(messages);
	const own = useOwn(session, value);
	const name = own === undefined ? undefined : own.name || t("ownUnnamed");
	useEffect(() => onName(name), [name, onName]);
	return null;
}

export function OwnPaneView({ session, route }: SidePartProps<OwnAt>) {
	const { t } = useMessages(messages);
	const { conversation, agent } = route.value;
	const at = useMemo(() => ({ session, conversation, agent }), [session, conversation, agent]);
	const own = useOwn(session, route.value);
	const hold = useHeld(HarnessOwnSteps, at, ENTRIES);
	const chat = useMemo(() => ({ session, conversation }), [session, conversation]);
	const now = useHeld(HarnessNow, chat, NOW);
	const harness = now.kind === "ready" ? now.held.data.now.harness : "";
	const title = harness === "" ? t("harness") : HARNESSES[harness].title;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading" || own === undefined) return null;
	return <Opened entries={hold.held.data.entries} held={hold.held} own={own} title={title} />;
}

type Held = Extract<ReturnType<typeof useHeld<typeof HarnessOwnSteps, typeof ENTRIES>>, { kind: "ready" }>["held"];

function Opened({
	own,
	entries,
	held,
	title,
}: {
	readonly own: OwnAgent;
	readonly entries: readonly { readonly n: number; readonly entry: Entry }[];
	readonly held: Held;
	readonly title: string;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const list = useRef<HTMLDivElement>(null);
	const following = useRef(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when what is shown changes.
	useLayoutEffect(() => {
		if (following.current && list.current !== null) list.current.scrollTop = list.current.scrollHeight;
	}, [entries]);
	const { about, model, effort, state, error, canStop } = own;
	const isWorking = isAtWork(own);
	const what = [about, model, effort].filter((one) => one !== "").join(" · ");
	const stop = held.can.stop;
	return (
		<div className={styles.pane} data-harness-own-pane={own.id} data-state={state}>
			<div
				className={styles.scroller}
				data-follows-end=""
				onScroll={({ currentTarget: now }) => {
					following.current = now.scrollHeight - now.scrollTop - now.clientHeight < AT_END;
				}}
				ref={list}
				tabIndex={-1}
			>
				<TranscriptColumn>
					<div className={styles.content} data-selectable="">
						{what === "" ? null : <Text className={styles.quiet}>{what}</Text>}
						{(entries[0]?.n ?? 0) > 0 ? <Text className={styles.quiet}>{t("ownEarlier")}</Text> : null}
						{entries.length === 0 ? <Text className={styles.quiet}>{t("ownNothing", title)}</Text> : null}
						{entries.map(({ n, entry }) => (
							<div className={styles.entry} key={n}>
								<Line entry={entry} live={isWorking} />
							</div>
						))}
						{error === "" ? null : (
							<Text className={styles.quiet} data-failed={state === "failed" ? "" : undefined}>
								{error}
							</Text>
						)}
					</div>
				</TranscriptColumn>
			</div>
			<TranscriptDock>
				<div className={styles.foot} data-harness-own-foot="">
					<WorkingMark working={isWorking} />
					<span className={styles.footText}>
						{t("ownState", state)} {t("ownLed", title)}
					</span>
					{isWorking && canStop && stop !== undefined ? (
						<Button
							data-harness-own-stop=""
							density="compact"
							hierarchy="secondary"
							onClick={() => void action.run((ctx) => stop.halt(ctx))}
							pending={action.pending}
						>
							{t("stop")}
						</Button>
					) : null}
				</div>
				<ErrorLine text={action.error} />
			</TranscriptDock>
		</div>
	);
}

/** In the chat: the subagent the harness started, as Pi shows the one its agent did. */
export function OwnStarted({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const { title, file } = (call.args.kind === "object" ? call.args.value : {}) as Record<string, unknown>;
	const name = typeof title === "string" && title !== "" ? title : t("ownUnnamed");
	// Which chat's and which one: a card isn't told where it stands.
	const at = ownRoute.parse(typeof file === "string" ? file.split("/") : [])?.value;
	const press = side === undefined || at === undefined ? undefined : () => side.open(OwnPane, at);
	return (
		<FileCard.Root className={styles.card} data-harness-own-card={at?.agent ?? ""}>
			<FileCard.Icon>
				<SmartToyIcon />
			</FileCard.Icon>
			<FileCard.Title render={press === undefined ? undefined : <button onClick={press} type="button" />}>
				{name}
			</FileCard.Title>
			<FileCard.Description>{t("ownStarted")}</FileCard.Description>
			{press === undefined ? null : (
				<FileCard.Actions>
					<IconButton aria-label={t("ownOpen", name)} hierarchy="tertiary" onClick={press}>
						<OpenInFullIcon />
					</IconButton>
				</FileCard.Actions>
			)}
		</FileCard.Root>
	);
}
