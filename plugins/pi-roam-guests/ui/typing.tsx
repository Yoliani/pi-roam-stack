// A guest at work, at the end of the chat, as somebody typing: its picture and three moving dots, where its answer will
// stand. One that can't be reached says why there, in one slim line, with the call again. Pi has no place inside the transcript for it, so the transcript's own token is wrapped, and this stands right
// under its list, above the message box. The tokens nearer to the box are taken by other plugins, and one wins alone.

import { IconButton } from "@earendil-works/elanor-react";
import { contribute } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	ErrorLine,
	RefreshIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { Transcript, TranscriptColumn } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, type ComponentType, useEffect, useRef, useState } from "react";
import { Seats } from "../contract.ts";
import { messages } from "../messages.ts";
import { type GuestsHost, guestsPlugin } from "../plugin.ts";
import { Portrait } from "./face.tsx";
import styles from "./guests.module.css";
import { type Held, type SeatNow, useSilent } from "./seats.tsx";

type TranscriptProps = ComponentProps<typeof Transcript>;

/** Wraps the transcript once Pi's own is there: with another plugin's in its place, that one shows and this doesn't. */
export function typingUnderTranscript(host: GuestsHost): void {
	contribute(host, guestsPlugin.id("typing"), (self) => {
		const components = self.registry(Components);
		const wrapper = self.writable<ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, wrapper);
		const wrap = (now: typeof components.value) => {
			if (wrapper.value.length > 0) return;
			const BuiltIn = now.get(Transcript.name)?.value.component as ComponentType<TranscriptProps> | undefined;
			if (BuiltIn !== undefined) wrapper.set([componentOf(Transcript, withTyping(BuiltIn), { replaces: true })]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

const withTyping = (BuiltIn: ComponentType<TranscriptProps>) =>
	function TranscriptWithGuests(props: TranscriptProps) {
		return (
			<>
				<BuiltIn {...props} />
				<InMain {...props} />
			</>
		);
	};

/** Guests are called into a chat's main conversation, not into a subagent's. */
function InMain({ session, conversation }: TranscriptProps) {
	const main = useMainConversation(session);
	return main.kind === "ready" && main.main === conversation ? <AtWork session={session} /> : null;
}

function AtWork({ session }: Pick<TranscriptProps, "session">) {
	const hold = useHeld(Seats, { session }, ["seats"]);
	const seats = hold.kind === "ready" ? hold.held.data.seats : [];
	const shown = seats.filter(({ state }) => state !== "answered");
	const said = useStartsSaid(seats);
	return (
		<>
			{/* There before it says anything, so that a screen reader notices its words. */}
			<span aria-live="polite" className={styles.spoken}>
				{said}
			</span>
			{hold.kind === "ready" && shown.length > 0 ? <Typings plain={hold.held.plain} seats={shown} /> : null}
		</>
	);
}

/**
 * What a screen reader is to hear as guests start, once for each call. A region of its own: in the page's shared one,
 * what Pi says of its own agent, which starts at the same time, would take its place.
 */
function useStartsSaid(seats: readonly SeatNow[]): string {
	const { t } = useMessages(messages);
	const [said, setSaid] = useState("");
	const told = useRef(new Set<string>());
	const starting = seats.filter(({ state }) => state === "calling" || state === "working");
	const names = starting.map(({ guest }) => guest).join(" ");
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs as somebody starts or ends, which `names` says.
	useEffect(() => {
		// All who start at once in one, and a moment later, as the region may be new.
		const news = starting.filter(({ guest }) => !told.current.has(guest));
		told.current = new Set(starting.map(({ guest }) => guest));
		if (news.length === 0) return;
		setSaid("");
		setTimeout(() => setSaid(news.map(({ name }) => t("seatWorking", name)).join(". ")), 200);
	}, [names, t]);
	// Cleared, so that the same words are heard again at the next call.
	useEffect(() => {
		if (said === "") return;
		const timer = setTimeout(() => setSaid(""), 5_000);
		return () => clearTimeout(timer);
	}, [said]);
	return said;
}

function Typings({ seats, plain }: { readonly seats: readonly SeatNow[]; readonly plain: Held["plain"] }) {
	return (
		<TranscriptColumn>
			<div className={styles.typings}>
				{seats.map((seat) =>
					seat.state === "failed" ? (
						<Failed key={seat.guest} plain={plain} seat={seat} />
					) : (
						<Typing key={seat.guest} seat={seat} />
					),
				)}
			</div>
		</TranscriptColumn>
	);
}

/** One that can't be reached: why, and calling it again. */
function Failed({
	seat: { guest, name, face, why },
	plain,
}: {
	readonly seat: SeatNow;
	readonly plain: Held["plain"];
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<div className={styles.unreached} data-guest-failed="">
			<Portrait face={face} />
			<output>{`${t("seatFailed", name)}. ${t(`why${why}`)}`}</output>
			{why === "loop" ? null : (
				<IconButton
					aria-label={t("callAgain", name)}
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => plain.again({ guest }, ctx))}
					title={t("callAgain", name)}
				>
					<RefreshIcon />
				</IconButton>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

function Typing({ seat: { name, face, at } }: { readonly seat: SeatNow }) {
	const { t } = useMessages(messages);
	const silent = useSilent(at);
	return (
		<div className={styles.typing} data-guest-typing={silent ? "silent" : "working"}>
			<Portrait face={face} />
			{silent ? (
				<span className={styles.nothing}>{t("seatSilent", name)}</span>
			) : (
				<span aria-label={t("seatWorking", name)} className={styles.dots} role="img">
					<i />
					<i />
					<i />
				</span>
			)}
		</div>
	);
}
