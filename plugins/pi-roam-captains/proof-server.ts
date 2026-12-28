// A crew session's proof on the server: asked of the session's worker, told to its captain, and counted for the page.
// Who may read a session's transcript may read this, and nobody else. What is kept says up to which entry it was read.

import {
	type Caller,
	type Ctx,
	callerKeyOf,
	epochNow,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type SessionId,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type CrewId, type Proof, type ProofAnswer, type ProofLine, SessionProof } from "./contract.ts";
import { withSession } from "./control.ts";
import { proofText } from "./proof.ts";
import type { CaptainStore } from "./store.ts";
import { summaryOf } from "./transcript.ts";

type Root = Ctx<PiRoamPrincipal>;
type Host = ServerRuntime["host"];
type Store = Reference<typeof CaptainStore>;

/** How long a report waits for its proof, in ms: it goes without it rather than late. */
const REPORT_WAITS = 15_000;
/** How long anybody else waits. */
const LOOK_WAITS = 60_000;

/** The most lines the page gets, the newest. */
export const LINES_MAX = 100;

const look = (host: Host, session: SessionId, upTo: number | undefined, wait: number, root: Root): Promise<Proof> =>
	withSession(
		host,
		SessionProof,
		{ session },
		withAbortSignal(AbortSignal.timeout(wait), root) as Root,
		(proof, ctx) => withTicks(proof, "read")!.look(upTo === undefined ? {} : { upTo }, ctx),
	);

/** Session `session`'s proof now, and what it does; `null`: it can't be known. */
export async function proofNow(host: Host, session: SessionId, root: Root): Promise<ProofAnswer> {
	const summary = await summaryOf(session, root);
	const run = summary?.run ?? "idle";
	const state = run === "busy" ? ("working" as const) : run;
	// Archived: its worker is refused, and stays ended.
	if (summary === undefined) return { state, proof: null };
	try {
		return { state, proof: await look(host, session, undefined, LOOK_WAITS, root) };
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		reportError(`captains: the checks of session ${session} could not be read`, error, root);
		return { state, proof: null };
	}
}

/** Counts `proof` for the page of crew thing `crew`; without one nothing old stays there as if it were current. */
export async function keepProof(store: Store, crew: CrewId, session: SessionId, proof: Proof | null, root: Root) {
	if (proof === null) return void (await store.dropProof({ session }, root));
	const count = (result: string) => proof.checks.filter((check) => check.result === result).length;
	const line: ProofLine = {
		session,
		entry: proof.upTo,
		at: proof.at ?? epochNow(),
		passed: count("passed"),
		failed: count("failed"),
		unknown: count("unknown"),
		stale: proof.checks.filter(({ result, changed }) => result === "passed" && changed !== "no").length,
		claimed: proof.claimed.length,
		changed: proof.changed,
	};
	await store.keepProof({ crew, line }, root);
}

/** What stands under the report of run `run` of session `session`; never a reason for it not to arrive. */
export async function reportedProof(
	host: Host,
	session: SessionId,
	run: string,
	root: Root,
	keep: (proof: Proof | null) => Promise<void> = async () => {},
): Promise<string> {
	const unread = "\n\n[Which checks ran could not be read.]";
	try {
		// Archived meanwhile: its worker is refused, so nothing is waited for.
		if ((await summaryOf(session, root)) === undefined) {
			await keep(null);
			return unread;
		}
		// An answer's run is named by its entry: what came later is not its report's.
		const proof = await look(host, session, /^\d+$/.test(run) ? Number(run) : undefined, REPORT_WAITS, root);
		await keep(proof);
		const text = proofText(proof);
		return text === "" ? "" : `\n\n${text}`;
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		if (!isChordError(error, "gone"))
			reportError(`captains: a report of ${session} goes without its checks`, error, root);
		await keep(null);
		return unread;
	}
}

/** What is kept of crew thing `crew`'s sessions, for those of them whose transcript `caller` may read. */
export async function checksSeen(store: Store, crew: CrewId, caller: Caller, root: Root): Promise<ProofLine[]> {
	const { items } = await store.proofs.ofCrew.page({ crew }, LINES_MAX, root);
	if (caller.kind === "server") return [...items];
	const callerKey = callerKeyOf(caller);
	const may = await Promise.all(
		items.map(async ({ session }) => {
			const access = await root.get(SessionAccess, { session, callerKey });
			return (await until(access.answer, () => true, root))?.ticks.includes("read") === true;
		}),
	);
	return items.filter((_line, index) => may[index]);
}
