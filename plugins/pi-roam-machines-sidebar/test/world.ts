// The places, sessions and second machine the page tests start from, made on the case's real server.

import { BACKGROUND_CONTEXT, idOf, type PluginName, sessionOf, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath } from "@earendil-works/pi-roam/v1/web";
import type { RemoteAnswer } from "../remote.ts";
import { OtherMachine } from "./other-machine/contract.ts";

export const BY = { kind: "plugin", plugin: "pi.testing" as PluginName } as const;

/** The built-in plugins the coding app's sidebar draws with. */
export const SIDEBAR = [
	"things",
	"environments",
	"sessions",
	"transcript",
	"mentions",
	"layout",
	"coding",
	"commands",
	"providers",
	"preferences",
] as const;

/** Where the coding app shows. */
export const CODING = homePath([], CodingApp);

/** This Pi's own machine. */
export async function thisDevice({ things, pi }: ComponentPage): Promise<MachineId> {
	const place = (await things.placesIn(pi)).find(({ kind }) => kind === ThisDevice.name);
	const id = place && idOf(Machine, { thing: place.thing, kind: place.kind, implements: Machine.name });
	if (id === undefined) throw new Error("the server has no This device");
	return id;
}

/** Another machine in Pi, its own Pi having `answer`; `change` gives it other work. */
export async function otherMachine({ things, host, pi }: ComponentPage, name: string, answer: RemoteAnswer) {
	const thing = await things.make({
		kind: OtherMachine.name,
		workspace: pi,
		name,
		input: { pi: JSON.stringify(answer) },
		by: BY,
	});
	const machine = idOf(Machine, { thing, kind: OtherMachine.name, implements: Machine.name });
	if (machine === undefined) throw new Error("the test machine is no machine");
	const change = async (next: RemoteAnswer) => {
		const at = { workspace: pi, thing: thing as never };
		const held = withTicks(await host.get(OtherMachine.contract, at, BACKGROUND_CONTEXT), "edit");
		if (held === undefined) throw new Error("the owner may change it");
		await held.setPi({ pi: JSON.stringify(next) }, BACKGROUND_CONTEXT);
	};
	return { machine, change };
}

/** A session in `workspace` working in a new folder on `machine`. */
export async function session(
	{ things }: ComponentPage,
	workspace: ComponentPage["pi"],
	name: string,
	machine: MachineId,
) {
	const input = { model: null, location: { kind: "scratch", machine } };
	return sessionOf(await things.makeWorkspace({ kind: SessionWorkspace.name, workspace, name, input, by: BY }));
}

/** A project in Pi, or in the project `inside`, whose folder is `folder` on `machine`. */
export async function project(
	{ things, pi }: ComponentPage,
	name: string,
	machine: MachineId,
	folder: string,
	inside: ComponentPage["pi"] = pi,
) {
	return things.makeWorkspace({ kind: Project.name, workspace: inside, name, input: { machine, folder }, by: BY });
}
