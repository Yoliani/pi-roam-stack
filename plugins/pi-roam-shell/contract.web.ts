// The tab with a session's commands: at one of them, or at `""`, the list.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { CommandId } from "./own.ts";
import { shellPlugin } from "./plugin.ts";

export const CommandsPane = plugin(shellPlugin.name).sidePart<CommandId | "">("pane");
