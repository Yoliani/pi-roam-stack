// The page's side: the part in every message box, the place of its list, and how a message's comments are drawn.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, command } from "@earendil-works/pi-roam/v1/web";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { CommentsChip, copied } from "./chip.tsx";
import { CommentOnSelection } from "./commands.ts";
import { CommentsPart } from "./comments.tsx";
import { CommentsMention } from "./contract.ts";
import { dock } from "./dock.tsx";
import { messages } from "./messages.ts";
import { annotationsPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	dock(host);
	composerPart(self, { slot: "below", part: annotationsPlugin.id("comments"), component: CommentsPart });
	mentionType(self, CommentsMention, {
		title: messages.message("title"),
		icon: ChatBubbleIcon,
		chip: CommentsChip,
		dragText: copied,
	});
	command(self, CommentOnSelection);
	self.contribute(Translations, messages.translations);
});
