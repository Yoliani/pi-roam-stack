// What the plugin's parts share: the switch of the agents' tool, and the panel as a session's worker serves it.

import {
	agentTool,
	type JsonValue,
	nullable,
	num,
	obj,
	Session,
	SessionId,
	type Static,
	str,
	unsafe,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { genuiPlugin } from "./plugin.ts";

export const TOOL_SWITCHES = ["compose"] as const;

/** Whether the agents of a place get the tool. */
export const GenuiToolsKind = genuiPlugin.thing("tools", toolSwitches(TOOL_SWITCHES, "Generative UI"));

/** The agents' tool, as the transcript keeps its calls: a rename loses what was already drawn. */
export const COMPOSE_TOOL = agentTool(GenuiToolsKind.name, "compose");

/** What the panel holds: the arguments of the call that filled it, and when. */
export const PanelContent = obj({ call: str(), at: num(), args: unsafe<JsonValue>() });
export type PanelContent = Static<typeof PanelContent>;

/** A session's panel. Whoever reads the session's conversation reads it. */
export const SessionPanel = genuiPlugin.remote("session-panel", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { shown: nullable(PanelContent) },
	methods: {},
	ticks: { read: { gives: ["shown"] } },
});
