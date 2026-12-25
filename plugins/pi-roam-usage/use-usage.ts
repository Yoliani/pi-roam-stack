// The limits as the page knows them: each agent asked for by itself, so a slow CLI holds up no other, again every five
// minutes while the page is seen.

import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AGENTS, type AgentId, type AgentUsage, Usage } from "./contract.ts";

const EVERY_MS = 5 * 60_000;
/** A reading another page asked for a moment ago is as good as a new one. */
const SLACK_MS = 10_000;

export type Reading = {
	/** The agents read so far, in their order. */
	readonly agents: readonly AgentUsage[];
	/** The agents being read now. */
	readonly pending: ReadonlySet<AgentId>;
	/** The time the readings are shown at: the last answer's. */
	readonly now: number;
	/** Reads every agent whose reading is older than `maxAge` milliseconds. */
	readonly read: (maxAge: number) => void;
};

const NONE: ReadonlySet<AgentId> = new Set();

/** The agents' limits; `undefined` while the server isn't reached, and for a reader who may not. */
export function useUsage(): Reading | undefined {
	const hold = useHeld(Usage, {}, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [answers, setAnswers] = useState<Partial<Record<AgentId, AgentUsage>>>({});
	const [pending, setPending] = useState(NONE);
	const [now, setNow] = useState(() => Date.now());

	const read = useCallback(
		(maxAge: number) => {
			if (held === undefined) return;
			setPending(new Set(AGENTS));
			for (const agent of AGENTS) {
				void overlap((ctx) => held.plain.read({ agent, maxAge }, ctx)).then((reply) => {
					// A call that failed (the link dropped) keeps what was known.
					if (reply.kind === "done") setAnswers((was) => ({ ...was, [agent]: reply.value }));
					setPending((was) => new Set([...was].filter((each) => each !== agent)));
					setNow(Date.now());
				});
			}
		},
		[held, overlap],
	);

	const reached = held !== undefined;
	useEffect(() => {
		if (!reached) return;
		const seen = () => {
			if (document.visibilityState === "visible") read(EVERY_MS - SLACK_MS);
		};
		seen();
		const timer = setInterval(seen, EVERY_MS);
		document.addEventListener("visibilitychange", seen);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", seen);
		};
	}, [reached, read]);

	const agents = useMemo(() => AGENTS.flatMap((agent) => answers[agent] ?? []), [answers]);
	return useMemo(() => (reached ? { agents, pending, now, read } : undefined), [reached, agents, pending, now, read]);
}
