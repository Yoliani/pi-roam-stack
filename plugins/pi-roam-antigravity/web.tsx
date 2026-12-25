// The Antigravity conversation on the page: its title, icon, make form, view and texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ConversationKind, ConversationView } from "./contract.ts";
import { ConversationMake } from "./conversation-make.tsx";
import { CONVERSATION_READ, ConversationScreen } from "./conversation-view.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, ConversationKind, {
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		make: { component: ConversationMake },
		views: [
			{
				id: ConversationView,
				title: messages.message("view"),
				area: "main",
				component: ConversationScreen,
				read: CONVERSATION_READ,
			},
		],
	});
	self.contribute(Translations, messages.translations);
});
