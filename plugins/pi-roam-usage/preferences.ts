// What is kept per person: the agent whose limits the ring shows.

import { AgentId } from "./contract.ts";
import { usagePlugin } from "./plugin.ts";

export const ShownAgent = usagePlugin.preference<AgentId>("shown-agent", {
	version: 1,
	schema: AgentId,
	default: "claude",
});
