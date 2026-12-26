// An automation an agent would like to have outside its own session: one that starts sessions, or wakes another. The
// agent gets no right by it. A person reads all of it and approves, and their page makes it as them (`Mine.make`), with
// their rights: from then on it is theirs, as if they had filled in the form.

import { obj, participant } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { AutomationId, Draft } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";

export const Proposal = automationsPlugin.request("proposal", {
	version: 1,
	input: obj({ draft: Draft }),
	answer: obj({ automation: AutomationId }),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	title: messages.message("proposalTitle"),
	describe: ({ draft }) => draft.name,
	waiting: "Waiting for a person to approve the automation",
});
