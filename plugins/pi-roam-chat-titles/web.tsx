// The plugin on the page: its settings, and "Write a new title" in a session's menu and the command menu.

import {
	type Context,
	contribute,
	defineFacet,
	PluginError,
	type SessionId,
	sessionOf,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Command, command, EditIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { commandPart } from "./command.tsx";
import { TitleDesk, TitlesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { titlesPlugin } from "./plugin.ts";
import { READ, TitleMake, TitleSettingsPart } from "./settings.tsx";

export const WriteTitle: Command = { id: titlesPlugin.id("write"), title: messages.message("write"), icon: EditIcon };

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, TitlesKind, {
		title: messages.message("title"),
		icon: EditIcon,
		views: [],
		configuration: true,
		make: { component: TitleMake },
		settings: { component: TitleSettingsPart, read: READ },
		hiddenLine: messages.message("hiddenLine"),
	});
	command(self, WriteTitle);
	contribute(host, titlesPlugin.id("write"), (object) => {
		const desk = object.get(TitleDesk, {});
		/** Gives `session` a new title; throws a refusal people read. */
		const write = async (session: SessionId, context: Context) => {
			const written = await desk.write!({ session }, context);
			if ("none" in written)
				throw new PluginError(titlesPlugin.id(written.none), `chat titles: ${written.none}`, {
					message: messages.message(written.none),
				});
		};
		composerPart(object, {
			slot: "footer",
			part: titlesPlugin.id("write"),
			component: commandPart(WriteTitle, write),
		});
		object.contribute(CodingRailActions, [
			{
				id: WriteTitle.id,
				title: messages.message("write"),
				order: 70,
				icon: EditIcon,
				appliesTo: (row) =>
					row.kind === "workspace" &&
					row.workspaceKind === SessionWorkspace.name &&
					row.presence.kind === "present",
				run: async (row, ctx) => {
					if (row.kind === "workspace") await write(sessionOf(row.workspace), ctx);
				},
			},
		]);
	});
});
