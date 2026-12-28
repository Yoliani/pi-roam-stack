// The harness conversation on the page: its title, icon, make form, view and texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ConversationKind, ConversationView } from "./contract.ts";
import { ConversationMake } from "./conversation-make.tsx";
import { CONVERSATION_READ, ConversationScreen } from "./conversation-view.tsx";
import { CommandsSource, NowLine } from "./engine/now-line.tsx";
import { enginePage } from "./engine/page.tsx";
import { pickers, StartSlot } from "./engine/start-row.tsx";
import { HarnessButton } from "./harness-button.tsx";
import { messages } from "./messages.ts";
import { harnessesPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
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
	enginePage(self);
	pickers(host);
	composerPart(self, { slot: "below", part: harnessesPlugin.id("start"), component: StartSlot });
	composerPart(self, { slot: "below", part: harnessesPlugin.id("now"), component: NowLine });
	composerPart(self, {
		slot: "suggestions",
		part: harnessesPlugin.id("commands"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("itsCommands"), source: CommandsSource },
	});
	composerPart(self, { slot: "footer", part: harnessesPlugin.id("harness-button"), component: HarnessButton });
	self.contribute(Translations, messages.translations);
});
