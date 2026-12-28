// Which harnesses can work on the machines of a place: installed there and signed in. Each machine is asked in one shell,
// with the harnesses' own commands, whose exit alone is read: no harness is started and nothing of a sign-in is seen.

import { arr, bool, method, obj, oneOf, Server, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { commandVariable, HARNESS_ID_MAX, HARNESS_IDS, HARNESSES, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import { FIND_OUTSIDE_APPS } from "./find.ts";

export const Readiness = oneOf("ready", "missing", "signedOut");
export type Readiness = Static<typeof Readiness>;

export const MachineHarnesses = obj({
	machine: MachineId,
	name: str(),
	harnesses: arr(obj({ harness: str<HarnessId>({ max: HARNESS_ID_MAX }), is: Readiness })),
});
export type MachineHarnesses = Static<typeof MachineHarnesses>;

/** For whoever is present in `workspace`: the harnesses on the machines they, or the agents, may use there. */
export const HarnessesHere = harnessesPlugin.remote("here", {
	version: 2,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** Machines asked a while ago, or `again`, are asked anew; one that doesn't answer is left out. */
		look: method(obj({ again: bool() }), arr(MachineHarnesses)),
	},
	ticks: { ask: { gives: ["look"] } },
});

/** The script that says for each harness whether it can work: `@<harness> <readiness>`. */
export function askScript(): string {
	const lines = HARNESS_IDS.map((id) => {
		const { check, notInApp } = HARNESSES[id];
		const { program, needs, signedIn } = check;
		const own = process.env[commandVariable(id)]?.trim().split(/\s+/)[0];
		// Another command of the person's own: only whether it is there can be told.
		const args = own ? [own, "", "", ""] : [program, needs ?? "", signedIn ?? "", notInApp ? "outside" : ""];
		return `ask ${id} ${args.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(" ")} &`;
	});
	return [
		FIND_OUTSIDE_APPS,
		"ask() {",
		'\t[ -z "$5" ] || { f=$(outside "$2") || { echo "@$1 missing"; return; }; PATH="$(dirname "$f"):$PATH"; }',
		'\tcommand -v "$2" >/dev/null 2>&1 || { echo "@$1 missing"; return; }',
		'\t[ -z "$3" ] || command -v "$3" >/dev/null 2>&1 || { echo "@$1 missing"; return; }',
		'\t[ -z "$4" ] || sh -c "$4" </dev/null >/dev/null 2>&1 || { echo "@$1 signedOut"; return; }',
		'\techo "@$1 ready"',
		"}",
		...lines,
		"wait",
	].join("\n");
}

/** What the script printed; a harness it said nothing of isn't in it. */
export function readAnswer(printed: string): { harness: HarnessId; is: Readiness }[] {
	return HARNESS_IDS.flatMap((harness) => {
		const is = new RegExp(`^@${harness} (ready|missing|signedOut)$`, "m").exec(printed)?.[1];
		return is === undefined ? [] : [{ harness, is: is as Readiness }];
	});
}
