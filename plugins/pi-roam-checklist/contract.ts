// What the plugin's parts share, and what another plugin may use: a session's checklist (`SessionChecklist`) with
// `progress`, which says "3 of 7" and the step at work. It is served by the session's own worker, so holding it starts
// that worker if it sleeps.

import {
	agentTool,
	arr,
	bool,
	int,
	method,
	nullable,
	obj,
	oneOf,
	PersonId,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { checklistPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** One switch for all of it: a list that can be set and not changed would be of no use. */
export const SWITCHES = ["keep"] as const;

/** Whether the agents of a place keep a checklist. */
export const ChecklistTools = checklistPlugin.thing("tools", toolSwitches(SWITCHES, "Checklist"));

export const SET_TOOL = agentTool(ChecklistTools.name, "set");
export const CHANGE_TOOL = agentTool(ChecklistTools.name, "change");
export const READ_TOOL = agentTool(ChecklistTools.name, "read");

/** The most characters of a step or a note, and the most steps of a list. */
export const TEXT_MAX = 200;
export const STEPS_MAX = 50;

export const StepState = oneOf("todo", "doing", "done", "skipped", "blocked");
export type StepState = Static<typeof StepState>;

/** `id` is never used twice in a session; `note` is a result or a reason, `""` for none. */
export const Step = obj({ id: int(), text: str(), state: StepState, note: str(), by: oneOf("agent", "person") });
export type Step = Static<typeof Step>;

/** `ended`: a person closed it with steps left. */
export const List = obj({ startedAt: int(), ended: bool(), steps: arr(Step) });
export type List = Static<typeof List>;

/** `total` leaves out what was skipped; `step` is the one in progress, `""` for none. */
export const Progress = obj({ done: int(), total: int(), step: str(), isOver: bool() });
export type Progress = Static<typeof Progress>;

const StepText = str({ min: 1, max: TEXT_MAX });
const Id = int({ min: 1 });
/** The step it comes after; 0: the first. */
const After = int({ min: 0 });

/** A session's checklist. Its ticks are the session's own: who reads the chat reads it, who may write there changes it. */
export const SessionChecklist = checklistPlugin.remote("session-checklist", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {
		list: nullable(List),
		/** The ones before, the newest first. */
		earlier: arr(List),
		progress: nullable(Progress),
	},
	methods: {
		add: method(obj({ text: StepText, after: After })),
		reword: method(obj({ id: Id, text: StepText })),
		tick: method(obj({ id: Id, done: bool() })),
		move: method(obj({ id: Id, after: After })),
		remove: method(obj({ id: Id })),
		end: method(obj({})),
	},
	ticks: {
		read: { gives: ["list", "earlier", "progress"] },
		send: { gives: ["add", "reword", "tick", "move", "remove", "end"] },
	},
});

export const EditKind = oneOf("added", "reworded", "ticked", "unticked", "moved", "removed", "ended");
export type EditKind = Static<typeof EditKind>;

/** A person's changes as the transcript keeps them, beside the words the agent read. */
export const Told = obj({ person: PersonId, name: str(), edits: arr(obj({ kind: EditKind, text: str() })) });
export type Told = Static<typeof Told>;
export const ToldEntry = checklistPlugin.entry<Told>("changed");
