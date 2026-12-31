import {
	arr,
	editor,
	method,
	obj,
	PersonId,
	plugin,
	SessionId,
	str,
	type WorkspaceId as Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";

const captains = plugin("edgardo.captains");

/** The Captains plugin's place, by its kind's name. */
export const Captain = captains.workspace("captain", { leaf: false, make: { atLeast: editor }, input: obj({}) });

export const Steering = captains.local("steering", {
	version: 1,
	params: {},
	members: {
		among: method(
			obj({ person: PersonId, captains: arr(WorkspaceId) }),
			arr(obj({ captain: WorkspaceId, session: SessionId, name: str(), about: str() })),
		),
	},
});

/** What a test made: a captain's chat and line, and who gave it access outside its place, if somebody did. */
export type Fake = { session: SessionId; name: string; about: string; giver?: PersonId };
/** While on, whose words direct a captain can't be told. */
export const silence = globalThis as { guestsTestSilence?: boolean };
export const fakes = (): Map<Workspace, Fake> => {
	const all = globalThis as { guestsTestCaptains?: Map<Workspace, Fake> };
	all.guestsTestCaptains ??= new Map();
	return all.guestsTestCaptains;
};
