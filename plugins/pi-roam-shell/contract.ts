// The plugin's kind: the switches of the agents' tools, one for one.

import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { shellPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** The agents' tools, in the order Settings shows them; and `move`, whether a person can move a running `bash`. */
export const SWITCHES = [
	"start",
	"list",
	"read",
	"wait",
	"write",
	"stop",
	"restart",
	"open",
	"send",
	"close",
	"move",
] as const;

export const ShellTools = shellPlugin.thing("tools", toolSwitches(SWITCHES, "Shell"));
