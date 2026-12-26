// The maker of the plugin's names: each is `edgardo.automations.<short>`. A module of its own that imports nothing of the
// plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

export const automationsPlugin = plugin("edgardo.automations");
