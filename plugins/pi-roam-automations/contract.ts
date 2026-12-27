// The plugin's kinds. `AutomationsPage` is the page's address: one thing in Pi with a view, so the page has a link, shows
// beside the coding app's sidebar and answers Back. It holds nothing: a person's automations are theirs (`own.ts`,
// `Mine`), whoever sees the page. `AutomationTools` switches the agents' tools, one for one.

import { viewer } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { automationsPlugin } from "./plugin.ts";

export const AutomationsPage = automationsPlugin.thing("page", {
	version: 1,
	ticks: { open: { label: messages.message("tickOpen"), for: "people", atLeast: viewer } },
	seed: { name: "Automations", input: {} },
});

/** The agents' tools, in the order Settings shows them. */
export const SWITCHES = [
	"schedule",
	"propose",
	"list",
	"change",
	"pause",
	"resume",
	"remove",
	"remind-person",
	"list-reminders",
	"remove-reminder",
] as const;

export const AutomationTools = automationsPlugin.thing("tools", toolSwitches(SWITCHES, "Automations"));
