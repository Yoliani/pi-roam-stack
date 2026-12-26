import { method, nul, obj, opt, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { readerPlugin } from "./plugin.ts";

const Wish = obj({ name: str(), why: str(), workspace: opt(WorkspaceId) });

/** What the tests have the plugin do. A real one uses the value and answers nothing of it. */
export const Asks = readerPlugin.local("asks", {
	version: 1,
	params: {},
	members: { read: method(Wish, union([str(), nul()])), request: method(Wish, str()) },
});
