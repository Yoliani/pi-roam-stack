// Sessions an agent would like to have archived. The agent gets no right by it: a person sees the list with what
// speaks against each, ticks what may go, and their page archives that as them (`Mine.archive`).

import { arr, int, obj, participant, SessionId } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { PROPOSED_MAX } from "./own.ts";
import { tidyPlugin } from "./plugin.ts";

export const Proposal = tidyPlugin.request("proposal", {
	version: 1,
	input: obj({ sessions: arr(SessionId, { min: 1, max: PROPOSED_MAX }) }),
	answer: obj({ archived: int(), left: int() }),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	title: messages.message("proposalTitle"),
	describe: ({ sessions }) => (sessions.length === 1 ? "1 session" : `${sessions.length} sessions`),
	waiting: "Waiting for a person to decide which sessions are archived",
});
