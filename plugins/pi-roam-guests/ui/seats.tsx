// Who was called into this chat, under its message box: how each is doing, why one can't be reached, and the way out.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { CloseIcon, RefreshIcon, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { Seats } from "../contract.ts";
import { messages } from "../messages.ts";
import { Face } from "./face.tsx";
import styles from "./guests.module.css";

/** Nothing came for so long: said, though it may still come. */
const SILENT_MS = 10 * 60_000;

/** Whether `at` is longer ago than that, also once it becomes so. */
function useSilent(at: number): boolean {
	const [now, setNow] = useState(Date.now);
	const left = at + SILENT_MS - now;
	useEffect(() => {
		if (left <= 0) return;
		const timer = setTimeout(() => setNow(Date.now()), left + 1);
		return () => clearTimeout(timer);
	}, [left]);
	return left <= 0;
}

export function SeatsBar({ session }: { readonly session: SessionId }) {
	const hold = useHeld(Seats, { session }, ["seats"]);
	if (hold.kind !== "ready") return null;
	const { data, plain } = hold.held;
	return data.seats.map((seat) => <Seat key={seat.guest} plain={plain} seat={seat} />);
}

type Held = Extract<ReturnType<typeof useHeld<typeof Seats, readonly ["seats"]>>, { kind: "ready" }>["held"];

function Seat({ seat, plain }: { readonly seat: Held["data"]["seats"][number]; readonly plain: Held["plain"] }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const { guest, name, face, state, why, at, along } = seat;
	const silent = useSilent(at) && state === "working";
	const words = {
		calling: "seatCalling",
		working: silent ? "seatSilent" : "seatWorking",
		answered: along ? "seatAlong" : "seatHere",
		failed: "seatFailed",
	} as const;
	const failed = state === "failed";
	return (
		<span
			className={`${styles.seat} ${failed ? styles.failed : ""}`}
			data-guest-seat={state}
			title={t(along ? "seatNoteAlong" : "seatNote")}
		>
			<Face face={face} />
			<output>
				{t(words[state], name)}
				{failed ? `. ${t(`why${why}`)}` : " · xAI"}
			</output>
			{failed && why !== "loop" ? (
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
			<IconButton
				aria-label={t("sendAway", name)}
				disabled={action.pending}
				hierarchy="tertiary"
				onClick={() => void action.run((ctx) => plain.leave({ guest }, ctx))}
				title={t("sendAway", name)}
			>
				<CloseIcon />
			</IconButton>
		</span>
	);
}
