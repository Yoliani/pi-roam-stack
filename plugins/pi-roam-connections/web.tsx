import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { composerPart, entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { ConnectionsKind, PersonalKind } from "./contract.ts";
import { PrivateNote, ResultNote, UnclearNote, WithheldNote } from "./entries.ts";
import { messages } from "./messages.ts";
import { connectionsPlugin } from "./plugin.ts";
import { ApprovalRequest, ConnectRequest, ConsentRequest } from "./requests.ts";
import { appsOnPage } from "./web/app-mention.tsx";
import { CableIcon } from "./web/cable-icon.tsx";
import { connectionCommands } from "./web/commands.tsx";
import { ConnectDescription, ConnectForm } from "./web/connect-card.tsx";
import { ConsentDescription, ConsentForm } from "./web/consent-form.tsx";
import { QuestionDescription, QuestionForm } from "./web/question-form.tsx";
import { ResultEntry } from "./web/result-entry.tsx";
import { SECTION } from "./web/section.ts";
import { ConnectionsSettings, MyConnections, PersonalSettings } from "./web/settings.tsx";
import { FirstConnection } from "./web/start.tsx";
import { ConnectionsStatus } from "./web/status.tsx";
import { PrivateEntry, UnclearEntry, WithheldEntry } from "./web/withheld-entry.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, ConnectionsKind, {
		title: messages.message("kindTitle"),
		icon: CableIcon,
		views: [],
		configuration: true,
		settings: { component: ConnectionsSettings },
		status: { component: ConnectionsStatus },
	});
	thingPage(self, PersonalKind, {
		title: messages.message("kindTitle"),
		icon: CableIcon,
		views: [],
		configuration: true,
		settings: { component: PersonalSettings },
	});
	preferenceSection(self, {
		name: SECTION,
		title: messages.message("pageTitle"),
		icon: CableIcon,
		component: MyConnections,
	});
	connectionCommands(self);
	appsOnPage(self);
	composerPart(self, { slot: "below", part: connectionsPlugin.id("first"), component: FirstConnection });
	requestForm(self, ApprovalRequest, QuestionForm, {
		title: messages.message("questionTitle"),
		icon: CableIcon,
		description: QuestionDescription,
	});
	requestForm(self, ConsentRequest, ConsentForm, {
		title: messages.message("questionTitle"),
		icon: CableIcon,
		description: ConsentDescription,
	});
	requestForm(self, ConnectRequest, ConnectForm, {
		title: messages.message("questionTitle"),
		icon: CableIcon,
		description: ConnectDescription,
	});
	entryRenderer(self, WithheldNote, WithheldEntry);
	entryRenderer(self, PrivateNote, PrivateEntry);
	entryRenderer(self, UnclearNote, UnclearEntry);
	entryRenderer(self, ResultNote, ResultEntry);
	self.contribute(Translations, messages.translations);
});
