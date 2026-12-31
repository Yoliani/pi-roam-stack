// The guests connected to this chat, as small pictures under its message box: called here, or writing to the captain
// whose chat it is. One that rests is quiet; a press says how it is doing and what goes to xAI, and has the ways out.
// One that can't be reached says why without a press.

import { Button, IconButton } from "@earendil-works/elanor-react";
import type { SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	Popover,
	RefreshIcon,
	useAction,
	useHeld,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { Seats } from "../contract.ts";
import { messages } from "../messages.ts";
import { Face } from "./face.tsx";
import styles from "./guests.module.css";

/** Nothing came for so long: said, though it may still come. */
const SILENT_MS = 10 * 60_000;

/** Whether `at` is longer ago than that, also once it becomes so. */
export function useSilent(at: number): boolean {
	/** The call that was silent for so long: a new one starts anew. */
	const [silent, setSilent] = useState(() => (Date.now() >= at + SILENT_MS ? at : undefined));
	useEffect(() => {
		const timer = setTimeout(() => setSilent(at), Math.max(0, at + SILENT_MS - Date.now()));
		return () => clearTimeout(timer);
	}, [at]);
	return silent === at;
}

const READ = ["seats", "writers"] as const;
type Held = Extract<ReturnType<typeof useHeld<typeof Seats, typeof READ>>, { kind: "ready" }>["held"];
export type SeatNow = Held["data"]["seats"][number];

/** A guest here: its seat if it was called, and whether it may write to the captain whose chat this is. */
type Here = {
	readonly guest: ThingId;
	readonly name: string;
	readonly face: string;
	readonly seat: SeatNow | undefined;
	readonly writes: boolean;
};

export function GuestsHere({ session, focus }: { readonly session: SessionId; readonly focus: () => void }) {
	const hold = useHeld(Seats, { session }, READ);
	if (hold.kind !== "ready") return null;
	const { data, plain } = hold.held;
	const here: Here[] = data.seats.map((seat) => ({
		guest: seat.guest,
		name: seat.name,
		face: seat.face,
		seat,
		writes: data.writers.some(({ guest }) => guest === seat.guest),
	}));
	for (const { guest, name, face } of data.writers)
		if (!here.some((each) => each.guest === guest)) here.push({ guest, name, face, seat: undefined, writes: true });
	return here.map((each) => <Guest focus={focus} here={each} key={each.guest} plain={plain} />);
}

function Guest({
	here,
	plain,
	focus,
}: {
	readonly here: Here;
	readonly plain: Held["plain"];
	readonly focus: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const { guest, name, seat } = here;
	const failed = seat?.state === "failed";
	return (
		<span className={`${styles.seat} ${failed ? styles.failed : ""}`} data-guest-here={seat?.state ?? "writes"}>
			<Connected focus={focus} here={here} plain={plain} />
			{failed ? <output>{`${t("seatFailed", name)}. ${t(`why${seat.why}`)}`}</output> : null}
			{failed && seat.why !== "loop" ? (
				<IconButton
					aria-label={t("callAgain", name)}
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => plain.again({ guest }, ctx))}
					title={t("callAgain", name)}
				>
					<RefreshIcon />
				</IconButton>
			) : null}
		</span>
	);
}

/** Its picture, and what a press on it opens. */
function Connected({
	here,
	plain,
	focus,
}: {
	readonly here: Here;
	readonly plain: Held["plain"];
	readonly focus: () => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { guest, name, face, seat, writes } = here;
	/** Nothing of it is left here: the focus goes to the message box, as its picture is gone. */
	const isGone = useRef(false);
	const first = useRef<HTMLDivElement>(null);
	const ended = (last: boolean) => {
		isGone.current = last;
		popup.onOpenChange(false);
		// A finger needs none, and it would bring the keyboard up.
		if (last && !matchMedia("(pointer: coarse)").matches) focus();
	};
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				render={
					<button aria-label={t("connected", name)} className={styles.connected} title={name} type="button">
						<Face face={face} />
					</button>
				}
			/>
			<Popover.Portal>
				<Popover.Positioner side="top" sideOffset={4}>
					<Popover.Popup
						className={styles.menu}
						data-guest-menu={guest}
						finalFocus={() => !isGone.current}
						initialFocus={first}
					>
						<Popover.Title className={styles.menuTitle}>{name}</Popover.Title>
						<div className={styles.ways} ref={first} tabIndex={-1}>
							{seat === undefined ? null : (
								<Way
									act={(ctx) => plain.leave({ guest }, ctx)}
									done={() => ended(!writes)}
									label={t("sendAway", name)}
								>
									<SeatWords seat={seat} />
								</Way>
							)}
							{writes ? (
								<Way
									act={(ctx) => plain.stop({ guest }, ctx)}
									done={() => ended(seat === undefined)}
									label={t("writerStop", name)}
								>
									<p>{t("writer", name)}</p>
								</Way>
							) : null}
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** How a called guest is doing, and what of this chat went to xAI. */
function SeatWords({ seat: { name, state, why, at, along } }: { readonly seat: SeatNow }) {
	const { t } = useMessages(messages);
	const silent = useSilent(at) && (state === "working" || state === "calling");
	const words = {
		calling: "seatCalling",
		working: "seatWorking",
		answered: along ? "seatAlong" : "seatHere",
		failed: "seatFailed",
	} as const;
	return (
		<>
			<p>
				{silent ? t("seatSilent", name) : t(words[state], name)}
				{state === "failed" ? `. ${t(`why${why}`)}` : ""}
			</p>
			<p className={styles.goes}>{t(along ? "seatNoteAlong" : "seatNote")}</p>
		</>
	);
}

/** One of the things a guest does here, and the way to end just that. */
function Way({
	children,
	label,
	act,
	done,
}: {
	readonly children: React.ReactNode;
	readonly label: string;
	readonly act: (ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0]) => Promise<unknown>;
	readonly done: () => void;
}) {
	const action = useAction();
	return (
		<section>
			{children}
			<Button
				disabled={action.pending}
				hierarchy="secondary"
				onClick={() =>
					void action.run(async (ctx) => {
						await act(ctx);
						done();
					})
				}
			>
				{label}
			</Button>
			<ErrorLine text={action.error} />
		</section>
	);
}
