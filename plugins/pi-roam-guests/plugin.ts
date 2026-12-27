// The maker of the plugin's names: each is `<name>.<short>`. It imports nothing of the plugin's.

import { type Ctx, type FacetHost, type PiRoamPrincipal, plugin } from "@earendil-works/pi-roam/v1";

export const guestsPlugin = plugin("edgardo.guests");

export type GuestsHost = FacetHost<PiRoamPrincipal>;
export type GuestsContext = Ctx<PiRoamPrincipal>;
