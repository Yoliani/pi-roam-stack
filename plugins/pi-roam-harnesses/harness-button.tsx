// The harness button in a session's composer, before Pi's model picker: the logo of who works here, Pi or a harness, and a
// menu to go on with another. A chat with something in it says what that does before it does it (`Switch`). A subagent has
// whom it was started with: only its logo shows.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConfirmSheet,
	Menu,
	PiMark,
	useAction,
	useHeld,
	useMessages,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { choiceOf, harnessOf, piChoice, useProvider } from "./engine/on-page.ts";
import { ChatLevel } from "./engine/permission.tsx";
import { useFooterRoom } from "./footer-room.ts";
import styles from "./harness-footer.module.css";
import { HarnessLogo } from "./harness-footer.tsx";
import { HARNESS_IDS, HARNESSES, type HarnessId } from "./harnesses.ts";
import { messages } from "./messages.ts";

const CHOICE = ["model", "name"] as const;
const AGENT = ["conversations"] as const;

/** Nothing outside a session: a start screen has the row under its message box. */
export function HarnessButton({ where: { session, conversation } }: ComposerButtonProps) {
	return session === undefined || conversation === undefined ? null : (
		<InSession conversation={conversation} key={conversation} session={session} />
	);
}

function InSession({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const provider = useProvider(session);
	const choice = useHeld(ConversationChoice, { session, conversation }, CHOICE);
	const agent = useSessionAgent(session, AGENT);
	const models = useSessionModels(session, "own");
	const nearest = useNearestDefaults(session);
	const rows = models.kind === "ready" ? models.rows : undefined;
	const model = choice.kind === "ready" ? choice.held.data.model : null;
	const harness = harnessOf(model, provider);
	// Pi's last model here, to go back to.
	const [last, setLast] = useState<ModelChoice>();
	useEffect(() => {
		if (model !== null && harness === undefined) setLast(model);
	}, [model, harness]);
	const held = agent.kind === "ready" ? agent.held : undefined;
	const configure = held?.can.configure;
	const action = useAction(configure);
	if (choice.kind !== "ready" || provider == null || held === undefined) return null;
	const isOffered = rows?.some((row) => row.provider === provider && row.models.length > 0) === true;
	const isSubagent = choice.held.data.name !== null;
	if (harness === undefined && (isSubagent || !isOffered || configure === undefined)) return null;
	const now = held.data.conversations.rows.find((row) => row.conversation === conversation);
	const defaults = nearest.kind === "ready" ? nearest.defaults?.model : undefined;
	const back = piChoice(rows, provider, last, defaults);
	return (
		<>
			<HarnessMenu
				back={back === null ? undefined : (nameIn(rows, back) ?? back.model)}
				harness={harness}
				isBusy={now?.run.kind === "busy"}
				isNew={now === undefined || now.lastActivityAt === 0}
				onSwitch={
					isSubagent || configure === undefined
						? undefined
						: async (to) => {
								const next = to === undefined ? back : choiceOf(provider, to);
								if (next === null) return undefined;
								const result = await action.run((ctx) =>
									configure.setModel({ conversation, model: next }, ctx),
								);
								return result.kind === "failed" ? result.error : undefined;
							}
				}
			/>
			{harness === undefined ? null : (
				<ChatLevel conversation={conversation} harness={harness} provider={provider} session={session} />
			)}
		</>
	);
}

const nameIn = (rows: readonly ProviderRows[] | undefined, { provider, model }: ModelChoice) =>
	rows?.find((row) => row.provider === provider)?.models.find((one) => one.model === model)?.name;

export type HarnessMenuProps = {
	/** Who works here; none: Pi. */
	readonly harness: HarnessId | undefined;
	/** The model Pi goes on with; none is offered: no way back. */
	readonly back: string | undefined;
	readonly isBusy: boolean;
	/** Nothing was said here yet. */
	readonly isNew: boolean;
	/** Goes on with a harness, or with Pi; answers why it didn't. None: it can't be changed here. */
	readonly onSwitch: ((to: HarnessId | undefined) => Promise<string | undefined>) | undefined;
};

export function HarnessMenu({ harness, back, isBusy, isNew, onSwitch }: HarnessMenuProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const sheet = useSheet();
	const lead = useRef<HTMLSpanElement>(null);
	const [asked, setAsked] = useState<{
		readonly from: HarnessId | undefined;
		readonly to: HarnessId | undefined;
		readonly back: string;
	}>();
	const [error, setError] = useState<string>();
	useFooterRoom(lead, "--footer-room-harnesses");
	const name = harness === undefined ? "Pi" : HARNESSES[harness].title;
	const logo = harness === undefined ? <PiMark size={16} /> : <HarnessLogo harness={harness} />;
	const change = async (to: HarnessId | undefined) => setError(await onSwitch?.(to));
	const pick = (to: HarnessId | undefined) => {
		setError(undefined);
		if (to === harness) return;
		if (isNew) return void change(to);
		// As it is now: the sheet still shows for a moment once the switch is made.
		setAsked({ from: harness, to, back: back ?? "" });
		// After the menu's own step in the page's history has closed.
		setTimeout(() => sheet.open("switch"));
	};
	return (
		<>
			<span className={styles.lead} ref={lead}>
				{onSwitch === undefined ? (
					<span className={styles.who} data-harness-is={harness ?? "pi"}>
						{logo}
						{name}
					</span>
				) : (
					<Menu.Root popup={popup}>
						<Menu.Trigger
							aria-label={t("chooseHarness", name)}
							className={harness === undefined ? styles.lead : styles.who}
							data-harness-button=""
							data-harness-is={harness ?? "pi"}
							title={t("chooseHarness", name)}
						>
							{logo}
							{harness === undefined ? null : <span className={styles.title}>{name}</span>}
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="start" side="top">
								<Menu.Popup>
									<Menu.Group>
										<Menu.GroupLabel>{isBusy ? t("switchLater") : t("goOnWith")}</Menu.GroupLabel>
										{[undefined, ...HARNESS_IDS].map((id) => (
											<Menu.Item
												data-harness-pick={id ?? "pi"}
												disabled={id !== harness && (isBusy || (id === undefined && back === undefined))}
												icon={id === undefined ? <PiMark size={16} /> : <HarnessLogo harness={id} />}
												key={id ?? "pi"}
												onClick={() => pick(id)}
											>
												{id === undefined ? "Pi" : HARNESSES[id].title}
												{id === harness ? ` · ${t("worksHere")}` : ""}
											</Menu.Item>
										))}
									</Menu.Group>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				)}
				{harness === undefined ? (
					<span aria-hidden="true" className={styles.bar}>
						|
					</span>
				) : null}
			</span>
			{error === undefined ? null : (
				<span className={styles.refused} role="alert">
					{error}
				</span>
			)}
			{asked !== undefined && sheet.isOpen("switch") ? (
				<Switch
					back={asked.back}
					from={asked.from}
					onClose={() => sheet.close()}
					onConfirm={async () => {
						const why = await onSwitch?.(asked.to);
						if (why !== undefined) throw new Error(why);
					}}
					to={asked.to}
				/>
			) : null}
		</>
	);
}

/** What going on with another does to a chat with something in it, said before it is done. */
function Switch({
	from,
	to,
	back,
	onConfirm,
	onClose,
}: {
	readonly from: HarnessId | undefined;
	readonly to: HarnessId | undefined;
	readonly back: string;
	readonly onConfirm: () => Promise<void>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const left = from === undefined ? "" : HARNESSES[from].title;
	const lines =
		to === undefined
			? [t("toPiReads", back, left), t("toPiKeeps", left)]
			: [
					t("toHarnessTold", HARNESSES[to].title, t("plan", to)),
					t("toHarnessTools", HARNESSES[to].title),
					t("toHarnessMay"),
					...(to === "claude-code" ? [t("remoteControl")] : []),
					t("toHarnessBack"),
				];
	const name = to === undefined ? "Pi" : HARNESSES[to].title;
	return (
		<ConfirmSheet
			act={t("goOn", name)}
			danger={false}
			data={{ "data-harness-switch": to ?? "pi" }}
			onClose={onClose}
			onConfirm={onConfirm}
			text={
				<span className={styles.lines}>
					{lines.map((line) => (
						<span key={line}>{line}</span>
					))}
				</span>
			}
			title={t("goOnTitle", name)}
		/>
	);
}
