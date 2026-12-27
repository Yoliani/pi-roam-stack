// A reminder an agent would like to set where no person who may write there asked for it: a person reads it on a card, and with
// one press it is theirs. The answer starts no turn of the agent's: a reminder costs nothing, neither does saying yes.

import { obj, participant, SessionId } from "@earendil-works/pi-roam/v1";
import { plainly } from "./hidden.ts";
import { messages } from "./messages.ts";
import { automationsPlugin } from "./plugin.ts";
import { ReminderDraft, ReminderId } from "./reminder.ts";

export const ReminderProposal = automationsPlugin.request("reminder-proposal", {
	version: 1,
	/** `session`: the asking agent's, which the reminder keeps a link to. */
	input: obj({ draft: ReminderDraft, session: SessionId }),
	answer: obj({ reminder: ReminderId }),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	title: messages.message("reminderProposalTitle"),
	describe: ({ draft }) => plainly(draft.text),
	waiting: "Waiting for a person to accept the reminder",
});
