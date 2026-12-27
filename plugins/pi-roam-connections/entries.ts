import type { View } from "./pack.ts";
import { connectionsPlugin } from "./plugin.ts";
import type { ServiceId } from "./services.ts";

/** Tells the person in the conversation that Google held something back. */
export const WithheldNote = connectionsPlugin.entry<{
	readonly service: ServiceId;
	readonly count: number;
	readonly reasons: string[];
}>("withheld");

/** Tells them that nobody knows whether a mail went out. */
export const UnclearNote = connectionsPlugin.entry<{ readonly service: ServiceId }>("unclear");

/** Says that personal accounts need a private chat, with Pi's own Share a press away. Names nobody. */
export const PrivateNote = connectionsPlugin.entry<Record<string, never>>("private");

/** Shows what a service gave back, as its pack draws it. The agent has the whole answer. */
export const ResultNote = connectionsPlugin.entry<View>("result");
