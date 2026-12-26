// A second machine for the page tests, with no network behind it: what the Pi on it has is what the test says. Also a
// question an agent asks a person, as another plugin's request: Pi has none of its own.

import { bool, editor, method, obj, participant, str } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { testMachine } from "./plugin.ts";

const messages = testMachine.messages({ en: { edit: "Edit" } });

export const OtherMachine = testMachine.thing("machine", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor },
	/** What the command reading its Pi prints: a `RemoteAnswer` as JSON (a plugin imports nothing outside its folder). */
	input: obj({ pi: str() }),
	methods: {
		/** Changes what its Pi has, as work there does. */
		setPi: method(obj({ pi: str() })),
	},
	ticks: { edit: { label: messages.message("edit"), for: "people", gives: ["setPi"], atLeast: editor } },
});

export const Question = testMachine.request("question", {
	version: 1,
	input: obj({ question: str() }),
	answer: obj({ yes: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	describe: ({ question }) => question,
	waiting: "Waiting for an answer",
});
