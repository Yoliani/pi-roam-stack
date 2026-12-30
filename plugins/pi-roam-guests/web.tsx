// The page: guests in the composer's `@` list, those called under its message box, their words, and their settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { GroupIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { composerPart, entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { GuestKind, GuestPost } from "./contract.ts";
import { messages } from "./messages.ts";
import { guestsPlugin } from "./plugin.ts";
import { mentionGuests } from "./ui/mention.tsx";
import { Post } from "./ui/post.tsx";
import { SeatsBar } from "./ui/seats.tsx";
import { GuestSettings, MakeGuest, SETTINGS_READ } from "./ui/settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	mentionGuests(self);
	entryRenderer(self, GuestPost, ({ entry }) => <Post {...entry.data} />);
	composerPart(self, {
		slot: "below",
		part: guestsPlugin.id("seats"),
		component: ({ where }) => (where.session === undefined ? null : <SeatsBar session={where.session} />),
	});
	thingPage(self, GuestKind, {
		title: messages.message("kindTitle"),
		icon: GroupIcon,
		views: [],
		configuration: true,
		make: { component: MakeGuest },
		settings: { component: GuestSettings, read: SETTINGS_READ },
	});
});
