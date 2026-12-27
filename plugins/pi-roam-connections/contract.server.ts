// For other plugins' server code: connector packs of their own.
import { connectionsPlugin } from "./plugin.ts";
import type { Pack, PackFiles } from "./server/packs.ts";

export type { PackFiles } from "./server/packs.ts";

/**
 * Connector packs, each as its files (`docs/connector-packs.md`). Contributors: any plugin. One that breaks a rule of the
 * format is left out and reported, and so is a second one for the same server or with the same name: Connections' own
 * come first. The value holds the packs by the host of the server they are for.
 */
export const Packs = connectionsPlugin.registry<readonly PackFiles[], ReadonlyMap<string, Pack>>("packs", {
	version: 1,
});
