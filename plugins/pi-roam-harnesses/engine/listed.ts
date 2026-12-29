// What a page is told of the harnesses' own models beside Pi's rows: which each machine has, how old that is, the effort a
// model starts with, and what a speed costs.

import { arr, bool, int, num, obj, oneOf, Server, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { HARNESS_ID_MAX, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessProviderId } from "./contract.ts";

const Name = str<HarnessId>({ max: HARNESS_ID_MAX });

export const MachineList = obj({
	machine: str(),
	harness: Name,
	/** When its list was last read; 0: never, what it has was told at work. */
	at: int({ min: 0 }),
	/** `asking`: it is read now; `failed`: it couldn't be, and `models` are from before. */
	is: oneOf("known", "asking", "failed"),
	models: arr(str()),
	/** It may hold models the account lacks. */
	mayHoldMore: bool(),
});
export type MachineList = Static<typeof MachineList>;

export const ModelDetail = obj({
	harness: Name,
	model: str(),
	/** The effort it starts with, `""`: not told. */
	first: str<ThinkingLevel | "">(),
	speeds: arr(obj({ id: str(), about: str(), times: num() })),
});
export type ModelDetail = Static<typeof ModelDetail>;

/** For whoever is present in `workspace` and reads its harnesses. */
export const HarnessLists = harnessesPlugin.remote("lists", {
	version: 2,
	params: { workspace: WorkspaceId, provider: HarnessProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		lists: arr(MachineList),
		details: arr(ModelDetail),
		/** The choices of before 0.8.0, shown only where one is chosen: `<harness>/<model>`. */
		old: arr(str()),
	},
});
