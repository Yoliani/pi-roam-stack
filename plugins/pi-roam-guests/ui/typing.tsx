// A guest at work, at the end of the chat, as somebody typing: its picture and three moving dots, where its answer will
// stand. Pi has no place inside the transcript for it, so the transcript's own token is wrapped, and this stands right
// under its list, above the message box. The tokens nearer to the box are taken by other plugins, and one wins alone.

import { announce } from "@earendil-works/elanor-react";
import { contribute } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { Transcript, TranscriptColumn } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, type ComponentType, useEffect, useRef } from "react";
import { Seats } from "../contract.ts";
import { messages } from "../messages.ts";
import { type GuestsHost, guestsPlugin } from "../plugin.ts";
import { Portrait } from "./face.tsx";
import styles from "./guests.module.css";
import { type SeatNow, useSilent } from "./seats.tsx";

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
	const busy = seats.filter(({ state }) => state === "calling" || state === "working");
	return busy.length === 0 ? null : <Typings busy={busy} />;
}

function Typings({ busy }: { readonly busy: readonly SeatNow[] }) {
	const { t } = useMessages(messages);
	const place = useRef<HTMLDivElement>(null);
	const told = useRef(new Set<string>());
	// Once for each time one starts, all in one: two told right after each other would leave only the second.
	useEffect(() => {
		const starting = busy.filter(({ guest }) => !told.current.has(guest));
		told.current = new Set(busy.map(({ guest }) => guest));
		if (starting.length > 0 && place.current !== null)
			announce(starting.map(({ name }) => t("seatWorking", name)).join(". "), place.current);
	}, [busy, t]);
	return (
		<TranscriptColumn>
			<div className={styles.typings} ref={place}>
				{busy.map((seat) => (
					<Typing key={seat.guest} seat={seat} />
				))}
			</div>
		</TranscriptColumn>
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
