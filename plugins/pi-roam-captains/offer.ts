// A session a person asked their captain for, before it exists: the captain fills in what it would be, and the person
// picks, with one press, whether it is an ordinary session in one of their projects or one of the captain's crew. The
// page makes the first as the person, with their own rights there, so the captain needs no role in their projects; the
// answer only says what was made.

import { editor, nul, obj, oneOf, SessionId, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";

/** Where a session a person asked for goes: one of their projects, or the captain's crew. */
export const Where = oneOf("project", "crew");

/** The longest first message an offer shows. */
export const BRIEF_MAX = 20_000;

/** The offer; `project` is the project's name as the captain knows it, `""`: none; `wants`: what the person said. */
export const SessionOffer = captainsPlugin.request("session-offer", {
	version: 1,
	input: obj({
		captain: WorkspaceId,
		name: str({ min: 1, max: 200 }),
		brief: str({ min: 1, max: BRIEF_MAX }),
		project: str({ max: 200 }),
		wants: union([Where, nul()]),
		location: union([LocationChoiceInput, nul()]),
		model: union([ModelChoice, nul()]),
	}),
	answer: obj({ where: Where, session: SessionId }),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: editor },
	title: messages.message("offerTitle"),
	describe: ({ name }) => name,
	waiting: "Waiting for a person to pick where the session goes",
});
