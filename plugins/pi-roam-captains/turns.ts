// What starts a turn of a captain that nobody wrote, as its chat keeps and draws it.

import { captainsPlugin } from "./plugin.ts";

/** It was quiet: a turn to put things in order before its context starts fresh. */
export const QuietTurn = captainsPlugin.entry<Record<string, never>>("quiet-turn");
