// Who reaches the plugin's objects on the server, and what they may do on a command's machine: read anew at every call.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Caller,
	type Ctx,
	constant,
	deny,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, givesTo, type Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer, machineDenial } from "@earendil-works/pi-roam/v1/server/environments";
import { messages } from "./messages.ts";

const IN: Admission<Record<string, never>> = allow({});
const NOT_ITS_WORKER: Admission<never> = deny("shell: a session's own agents only");
const NOT_HERE: Admission<never> = deny("shell: not present in this session", messages.message("notPresent"));
const NOT_A_PERSON: Admission<never> = deny("shell: for people");

/** A session's own worker, while its agents are present there: not once it is archived. */
export function admitOwnWorker(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	if (principal.kind !== "worker" || principal.session !== session) return constant(NOT_ITS_WORKER);
	return self.derive([givesTo(self, session, { kind: "agent", session })], ([given]) =>
		Object.hasOwn(given, session) ? IN : NOT_ITS_WORKER,
	);
}

/** A person present in the session. */
export function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	return self.derive([givesTo(self, session, caller)], ([given]) => (Object.hasOwn(given, session) ? IN : NOT_HERE));
}

/** A person with Use on the machine there. */
export function admitUser(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		const denial = machineDenial(machine, caller, answer?.implements === Machine.name ? answer : undefined);
		return denial === undefined ? IN : deny(denial.text, denial.message);
	});
}

/** Refuses `caller` unless they may use `machine` in `session` now: a person's Use, an agent's Work. */
export async function checkUse(
	things: Reference<typeof Things>,
	session: SessionId,
	machine: MachineId,
	caller: Caller,
	ctx: Ctx,
): Promise<void> {
	// Cast: a session is a workspace.
	const answer = await machineAnswer(things, session as string as WorkspaceId, machine, caller, ctx);
	checkMachine(machine, caller, answer);
}
