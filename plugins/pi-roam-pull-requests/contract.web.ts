// The plugin's parts on the page: the badge a sidebar puts beside a session, and the tab.
//
// Another plugin draws the badge by its name alone, needing nothing of this one installed:
// `plugin("edgardo.pulls").component<{ session: SessionId; working: boolean }>("badge")`.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { PullRef } from "./contract.ts";

const web = plugin("edgardo.pulls");

/** A session's pull request, a link opening it in the session; nothing without one. `working`: its agent runs. */
export const PullBadge = web.component<{ readonly session: SessionId; readonly working: boolean }>("badge");

/** The tab, at a pull request; at none, the session's own. */
export const PullPane = web.sidePart<PullRef | undefined>("pane");
