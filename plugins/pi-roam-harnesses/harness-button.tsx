// The harness button in a session's own composer, before Pi's model picker: Pi's mark, as Pi answers there, and a menu
// of the harnesses. A pick makes a conversation with that harness in the session, on the machine and in the folder this
// chat works in (its home folder when it works nowhere), and opens it beside the chat. Pi's own composer goes on writing to Pi.

import { idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	Menu,
	PiMark,
	useAction,
	useMessages,
	usePopup,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef } from "react";
import { ConversationKind } from "./contract.ts";
import { useFooterRoom } from "./footer-room.ts";
import styles from "./harness-footer.module.css";
import { HarnessLogo } from "./harness-footer.tsx";
import { HARNESS_IDS, HARNESSES, type HarnessId } from "./harnesses.ts";
import { messages } from "./messages.ts";

const LOCATION = ["location", "settings", "main"] as const;
const NO_READ = [] as const;

/** Where a harness starts: a machine (none: This device) and a folder on it (`~`: its home folder). */
export type Where = { readonly machine?: MachineId | undefined; readonly folder: string };

const HOME: Where = { folder: "~" };

/** Nothing outside a session: a new-session screen has no session to make the conversation in. */
export function HarnessButton({ where }: ComposerButtonProps) {
	return where.session === undefined ? null : <InSession conversation={where.conversation} session={where.session} />;
}

function InSession({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
}) {
	return <HarnessMenu session={session} where={useWhere(session, conversation)} />;
}

/**
 * Where `session`'s `conversation` works: its own choice, else the main conversation's, else the session's; `undefined`
 * while it isn't known.
 */
function useWhere(session: SessionId, conversation: ConversationKey | undefined): Where | undefined {
	const agents = useThings(session, { kind: AgentKind });
	const nearest = agents.kind === "ready" ? agents.rows.at(-1) : undefined;
	const own = nearest === undefined ? undefined : idOf(AgentKind, nearest);
	const agent = useThing(AgentKind, session, own, LOCATION);
	if (agents.kind === "loading" || agent.kind === "loading") return undefined;
	if (agent.kind !== "ready") return HOME;
	const { location, settings, main } = agent.held.data;
	const ownOf = (key: ConversationKey | null | undefined) =>
		settings.rows.find((row) => row.conversation === key)?.location;
	const chosen = [ownOf(conversation), ownOf(main), location].find((one) => one !== undefined);
	return chosen ?? HOME;
}

/** The button and its menu; nothing can be picked until `where` is known. */
export function HarnessMenu({ session, where }: { readonly session: SessionId; readonly where: Where | undefined }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const side = useSessionSide();
	const hold = useWorkspace(session, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const make = held?.can.make;
	const action = useAction(held);
	const lead = useRef<HTMLSpanElement>(null);
	const shown = side !== undefined && make !== undefined;
	useFooterRoom(lead, "--footer-room-harnesses", shown);
	if (side === undefined || make === undefined) return null;
	const pick = (harness: HarnessId) => {
		if (where === undefined) return;
		void action.run(async (ctx) => {
			const args = { kind: ConversationKind.name, name: HARNESSES[harness].title, input: { harness, ...where } };
			side.open((await make.makeThing(args, ctx)).thing);
		});
	};
	return (
		<>
			<span className={styles.lead} ref={lead}>
				<Menu.Root popup={popup}>
					<Menu.Trigger
						aria-label={t("chooseHarness")}
						className={styles.lead}
						data-harness-button=""
						disabled={action.pending}
						title={t("chooseHarness")}
					>
						<PiMark size={16} />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="start" side="top">
							<Menu.Popup>
								<Menu.Group>
									<Menu.GroupLabel>{t("workWith")}</Menu.GroupLabel>
									{HARNESS_IDS.map((id) => (
										<Menu.Item
											data-harness-pick={id}
											disabled={where === undefined}
											icon={<HarnessLogo harness={id} />}
											key={id}
											onClick={() => pick(id)}
										>
											{HARNESSES[id].title}
										</Menu.Item>
									))}
								</Menu.Group>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
				<span aria-hidden="true" className={styles.bar}>
					|
				</span>
			</span>
			{action.error === undefined ? null : (
				<span className={styles.refused} role="alert">
					{action.error}
				</span>
			)}
		</>
	);
}
