// The plugin's kinds and its mark. `TidyPage` is the page's address: one thing in Pi with a view, so it
// has a link and answers Back; it holds nothing, what a person archived and their rule are theirs (`own.ts`).
// `TidyTools` switches the agents' tools.

import { bool, viewer } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { tidyPlugin } from "./plugin.ts";

export const TidyPage = tidyPlugin.thing("page", {
	version: 1,
	ticks: { open: { label: messages.message("tickOpen"), for: "people", atLeast: viewer } },
	seed: { name: "Finished sessions", input: {} },
});

/** The agents' tools, in the order Settings shows them. */
export const SWITCHES = ["list", "propose"] as const;

export const TidyTools = tidyPlugin.thing("tools", toolSwitches(SWITCHES, "Tidy"));

/** A person's own mark on a session: never archived by their rule, nor from the list. */
export const Keep = tidyPlugin.mark("keep", bool(), false);
