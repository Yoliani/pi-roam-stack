// The message box of a captain's own chat: it names the captain, and above it stand the goal it proposes and
// what the captain and its crew wait on the person for, answered in place. The box is Pi's: its built-in implementations are read from the page's
// registry first, and only once both are there are wrappers contributed in their place. In any other chat a wrapper
// draws the built-in alone.

import { Button, Text } from "@earendil-works/elanor-react";
import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	RequestSheet,
	SheetFrame,
	useMessages,
	useMessageText,
	useRequest,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { Composer, SessionComposer, type SessionSide, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, type ComponentType, createContext, use, useEffect } from "react";
import styles from "./captains.module.css";
import { TellCard } from "./crew-card.tsx";
import { messages } from "./messages.ts";
import type { CaptainNow } from "./on-page.ts";
import { captainsPlugin } from "./plugin.ts";
import { type OpenRequest, useAsked } from "./requests.ts";

/** The captain whose own chat is drawn here. */
export const CaptainChat = createContext<CaptainNow | undefined>(undefined);

/** Where the captain's chat opens a thing beside itself: told from inside its frame, for what stands outside it. */
export const ChatSide = createContext<{ current: SessionSide | undefined }>({ current: undefined });

/** Opens the captain's goals, for a person who may decide about them. */
export const OpenGoals = createContext<(() => void) | undefined>(undefined);

type ComposerProps = ComponentProps<typeof Composer>;
type SessionComposerProps = ComponentProps<typeof SessionComposer>;

export function captainComposer(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, captainsPlugin.id("composer"), (self) => {
		const components = self.registry(Components);
		const wrappers = self.writable<ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, wrappers);
		const wrap = (now: typeof components.value) => {
			if (wrappers.value.length > 0) return;
			const builtIn = <P,>(name: string) => now.get(name)?.value.component as ComponentType<P> | undefined;
			const Box = builtIn<ComposerProps>(Composer.name);
			const Whole = builtIn<SessionComposerProps>(SessionComposer.name);
			if (Box === undefined || Whole === undefined) return;
			wrappers.set([
				componentOf(Composer, naming(Box), { replaces: true }),
				componentOf(SessionComposer, underNeeds(Whole), { replaces: true }),
			]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

function naming(BuiltIn: ComponentType<ComposerProps>) {
	return function CaptainNamedComposer(props: ComposerProps) {
		const { t } = useMessages(messages);
		const captain = use(CaptainChat);
		// One given names a subagent, or says why nothing can be written.
		const placeholder = props.placeholder ?? (captain === undefined ? undefined : t("messageTo", captain.name));
		return <BuiltIn {...props} placeholder={placeholder} />;
	};
}

function underNeeds(BuiltIn: ComponentType<SessionComposerProps>) {
	return function CaptainSessionComposer(props: SessionComposerProps) {
		const captain = use(CaptainChat);
		const told = use(ChatSide);
		const side = useSessionSide();
		const isOwn = captain?.session === props.session;
		useEffect(() => {
			if (!isOwn) return;
			told.current = side;
			return () => {
				told.current = undefined;
			};
		}, [isOwn, told, side]);
		return (
			<>
				{captain?.session === props.session ? (
					<>
						<TellCard session={props.session} />
						<Proposed captain={captain} />
						<NeedsYou captain={captain} />
					</>
				) : null}
				<BuiltIn {...props} />
			</>
		);
	};
}

/** The goal the captain proposes, which waits for this person's yes or no. */
function Proposed({ captain }: { readonly captain: CaptainNow }) {
	const { t } = useMessages(messages);
	const open = use(OpenGoals);
	if (captain.proposal === "" || open === undefined) return null;
	return (
		<div className={styles.needsYou}>
			<button className={styles.needs} data-captain-proposal="" onClick={open} type="button">
				<span>{t("goalPill", captain.proposal)}</span>
			</button>
		</div>
	);
}

/** An open request and the name of the session that asks. */
type Ask = OpenRequest & { readonly from: string };

/** How many requests wait, with the first one's words; a press opens them all to answer. Nothing while none waits,
 * unless that could not be read. */
function NeedsYou({ captain }: { readonly captain: CaptainNow }) {
	const { t } = useMessages(messages);
	const { asked, failed, retry } = useAsked();
	// Its chat keeps the name the captain was made with.
	const chat = captain.chat === undefined ? [] : [{ workspace: captain.chat.workspace, name: captain.name }];
	const sessions = [...chat, ...captain.crew];
	const asks = sessions.flatMap(({ workspace, name }): Ask[] =>
		(asked.get(workspace) ?? []).map((open) => ({ ...open, from: name })),
	);
	// Its own component, so the last answer closes the open sheet with it.
	return (
		<>
			{failed ? (
				<output className={styles.needsYou} data-captain-needs-failed="">
					<Text>{t("notRead")}</Text>
					<Button density="compact" hierarchy="tertiary" onClick={retry}>
						{t("retry")}
					</Button>
				</output>
			) : null}
			{asks.length === 0 ? null : <Needs asks={asks} />}
		</>
	);
}

function Needs({ asks }: { readonly asks: readonly Ask[] }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sheet = useSheet();
	const words = asks[0]?.words;
	return (
		<div className={styles.needsYou}>
			<button className={styles.needs} data-captain-needs="" onClick={() => sheet.open("needs-you")} type="button">
				<span className={styles.badge}>
					<span>{asks.length}</span>
				</span>
				<span>{words === undefined ? t("waiting") : typeof words === "string" ? words : text(words)}</span>
			</button>
			{sheet.isOpen("needs-you") ? (
				<SheetFrame onClose={sheet.close} title={t("needsYou")}>
					<div className={styles.asks}>
						{asks.map((ask) => (
							<Request ask={ask} key={ask.request} />
						))}
					</div>
				</SheetFrame>
			) : null}
		</div>
	);
}

/** One request's own form, under the name of the session that asks. */
function Request({ ask }: { readonly ask: Ask }) {
	const state = useRequest(ask.request);
	return (
		<section>
			<RequestSheet requester={ask.from} state={state} />
		</section>
	);
}
