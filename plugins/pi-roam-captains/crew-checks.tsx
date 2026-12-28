// The checks of a crew session on its captain's card: one line with how many ended how, and pressed, each of them, read
// anew from the session's transcript. What it says of them comes from there, never from the session's own words.

import { Button } from "@earendil-works/elanor-react";
import { idOf, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyboardArrowDownIcon,
	useAction,
	useHeld,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useState } from "react";
import styles from "./captains.module.css";
import { CrewKind, type Proof, type ProofLine, SessionProof } from "./contract.ts";
import { messages } from "./messages.ts";
import type { SessionRow } from "./on-page.ts";

const READ = ["checked"] as const;
const NONE: ReadonlyMap<string, ProofLine> = new Map();

/** What is kept of the checks of captain `captain`'s crew, by session. */
export function useChecks(captain: WorkspaceId): ReadonlyMap<string, ProofLine> {
	const things = useThings(captain, { kind: CrewKind, from: "here" });
	const thing = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, captain, thing === undefined ? undefined : idOf(CrewKind, thing), READ);
	const crew = hold.kind === "ready" ? hold.held : undefined;
	const checked = crew?.data.checked;
	const { overlap } = useAction(crew);
	const [lines, setLines] = useState(NONE);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a change of what is kept asks for another read
	useEffect(() => {
		if (crew === undefined) return;
		let current = true;
		void overlap((ctx) => crew.can.read!.checks({}, ctx)).then((reply) => {
			if (current && reply.kind === "done") setLines(new Map(reply.value.map((line) => [line.session, line])));
		});
		return () => {
			current = false;
		};
	}, [crew, checked, overlap]);
	return lines;
}

/** Whether `line` has something to say. */
const says = ({ passed, failed, unknown, claimed, changed }: ProofLine) =>
	passed + failed + unknown + claimed > 0 || changed === "yes";

/** The line of session `row`, and its details once pressed. */
export function Checks({ row, line }: { readonly row: SessionRow; readonly line: ProofLine | undefined }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	if (line === undefined || !says(line)) return null;
	const { passed, failed, unknown, stale, claimed } = line;
	const parts = [
		...(failed > 0 ? [t("checksFailed", failed)] : []),
		...(claimed > 0 ? [t("checksClaimed", claimed)] : []),
		...(unknown > 0 ? [t("checksUnknown", unknown)] : []),
		...(passed > 0 ? [t("checksPassed", passed)] : []),
		...(stale > 0 ? [t("checksStale")] : []),
	];
	// Cast: Pi checks a session's summary against its kind's.
	const summary = row.presence.summary as { readonly run?: string; readonly answeredAt?: number } | null;
	const isOld = summary?.run === "busy" || (summary?.answeredAt ?? 0) > line.at;
	const text = parts.length === 0 ? t("checksNone") : parts.join(" · ");
	return (
		<>
			<Button
				aria-expanded={open}
				className={styles.checks}
				data-captain-checks={row.workspace}
				data-tone={failed + claimed > 0 ? "bad" : undefined}
				density="compact"
				hierarchy="tertiary"
				onClick={() => setOpen(!open)}
			>
				<span>{isOld ? t("checksBefore", text) : text}</span>
				<KeyboardArrowDownIcon />
			</Button>
			{open ? <Details row={row} seen={line.entry} /> : null}
		</>
	);
}

/** Each check, read now; `seen`: a new count asks again. */
function Details({ row, seen }: { readonly row: SessionRow; readonly seen: number }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionProof, { session: sessionOf(row.workspace) }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [found, setFound] = useState<Proof | "failed">();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new count asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap((ctx) => held.can.read!.look({}, ctx)).then((reply) => {
			if (current) setFound(reply.kind === "done" ? reply.value : "failed");
		});
		return () => {
			current = false;
		};
	}, [held, seen, overlap]);
	if (found === "failed" || hold.kind === "failed" || hold.kind === "unavailable")
		return <ErrorLine text={t("checksAway")} />;
	if (found === undefined) return <p className={styles.checksNote}>{t("checksLoading")}</p>;
	return (
		<div className={styles.checksOpen} data-captain-checks-open="">
			<ul>
				{found.checks.map(({ command, result, why, changed, by, at }) => (
					<li data-result={result} key={`${by ?? ""} ${at} ${command}`}>
						<span className={styles.checksResult}>{t("checkResult", result)}</span> <code>{command}</code>{" "}
						{at === null ? null : <TimeAgo at={at} />}
						{by === undefined ? null : <p>{t("checkBy", by)}</p>}
						{why === undefined ? null : <p>{t("checkWhy", why)}</p>}
						{changed === "no" ? null : <p>{t(changed === "yes" ? "checkStale" : "checkMaybeStale")}</p>}
					</li>
				))}
				{found.claimed.map((command) => (
					<li data-result="failed" key={`said ${command}`}>
						<span className={styles.checksResult}>{t("checkMissing")}</span> <code>{command}</code>
						<p>{t("checkClaimed")}</p>
					</li>
				))}
			</ul>
			{found.more > 0 ? <p>{t("checksMore", found.more)}</p> : null}
			{found.checks.length === 0 ? <p>{t("checksNone")}</p> : null}
			{found.whole ? null : <p>{t("checksPart")}</p>}
			<p>{t("checksHow")}</p>
		</div>
	);
}
