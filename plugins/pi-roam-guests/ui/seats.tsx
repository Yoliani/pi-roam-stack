// The guests connected to this chat, as small pictures in the line of information under its message box (line.tsx):
// called here, or writing to the captain whose chat it is. They rest quiet; a press says how each is doing and what goes
// to xAI, and has the ways out. One that can't be reached has a sign on its picture; why, and the call again, stand
// above the message box (typing.tsx).

import { Button } from "@earendil-works/elanor-react";
import type { SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, Popover, useAction, useHeld, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { Seats } from "../contract.ts";
import { messages } from "../messages.ts";
import { Face } from "./face.tsx";
import styles from "./guests.module.css";
import { InTheLine } from "./line.tsx";

/** How many pictures stand in the line before a count takes over. */
const PICTURES = 3;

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
export type Held = Extract<ReturnType<typeof useHeld<typeof Seats, typeof READ>>, { kind: "ready" }>["held"];
export type SeatNow = Held["data"]["seats"][number];

const isFailed = ({ seat }: Here) => seat?.state === "failed";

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
	if (here.length === 0) return null;
	return (
		<InTheLine>
			<Connected focus={focus} here={here} plain={plain} />
		</InTheLine>
	);
}

/** Their pictures, as one button, and what a press on it opens. */
function Connected({
	here,
	plain,
	focus,
}: {
	readonly here: readonly Here[];
	readonly plain: Held["plain"];
	readonly focus: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const popup = usePopup();
	/** Nothing of them is left here: the focus goes to the message box, as their pictures are gone. */
	const isGone = useRef(false);
	const first = useRef<HTMLDivElement>(null);
	const ended = (last: boolean) => {
		isGone.current = last;
		popup.onOpenChange(false);
		// A finger needs none, and it would bring the keyboard up.
		if (last && !matchMedia("(pointer: coarse)").matches) focus();
	};
	// One that can't be reached is never among those only counted.
	const ordered = [...here.filter(isFailed), ...here.filter((each) => !isFailed(each))];
	const shown = ordered.slice(0, PICTURES);
	const [one] = here;
	const names = new Intl.ListFormat(locale).format(here.map(({ name }) => name));
	const label = [
		here.length === 1 && one !== undefined ? t("connected", one.name) : t("connectedAll", names),
		...here.filter(isFailed).map(({ name }) => t("seatFailed", name)),
	].join(". ");
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				render={
					<button aria-label={label} className={styles.connected} title={names} type="button">
						{shown.map(({ guest, face, seat }) => (
							<span className={styles.picture} data-guest-here={seat?.state ?? "writes"} key={guest}>
								<Face face={face} />
								{seat?.state === "failed" ? <span className={styles.sign}>!</span> : null}
							</span>
						))}
						{here.length > shown.length ? (
							<span className={styles.more}>+{here.length - shown.length}</span>
						) : null}
					</button>
				}
			/>
			<Popover.Portal>
				<Popover.Positioner side="top" sideOffset={4}>
					<Popover.Popup
						className={styles.menu}
						data-guest-menu=""
						finalFocus={() => !isGone.current}
						initialFocus={first}
					>
						<div className={styles.guests} ref={first} tabIndex={-1}>
							{ordered.map(({ guest, name, seat, writes }) => (
								<div key={guest}>
									{here.length === 1 ? (
										<Popover.Title className={styles.menuTitle}>{name}</Popover.Title>
									) : (
										<h2 className={styles.menuTitle}>{name}</h2>
									)}
									<div className={styles.ways}>
										{seat === undefined ? null : (
											<Way
												act={(ctx) => plain.leave({ guest }, ctx)}
												done={() => ended(here.length === 1 && !writes)}
												label={t("sendAway", name)}
											>
												<SeatWords seat={seat} />
											</Way>
										)}
										{writes ? (
											<Way
												act={(ctx) => plain.stop({ guest }, ctx)}
												done={() => ended(here.length === 1 && seat === undefined)}
												label={t("writerStop", name)}
											>
												<p>{t("writer", name)}</p>
											</Way>
										) : null}
									</div>
								</div>
							))}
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
