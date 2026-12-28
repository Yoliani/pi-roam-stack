// A service or one of its accounts, named with `@` in a message. It tells the agent which one to use and gives nothing.
import { obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { AccountId } from "./activity.ts";
import { connectionsPlugin } from "./plugin.ts";

const App = obj({
	/** The service as people call it. */
	service: str({ min: 1, max: 80 }),
	/** Which of its accounts; left out for a service that isn't connected. */
	account: opt(AccountId),
});
export type App = Static<typeof App>;
export const AppMention = defineMentionType(connectionsPlugin.id("app"), App);
