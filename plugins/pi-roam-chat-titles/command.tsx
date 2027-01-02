// The command menu's "Write a new title" for the session shown, and how it stands, under the message box.

import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import {
	type Command,
	ErrorLine,
	useAction,
	useCommand,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

const NOTHING = [] as const;

export function commandPart(write: Command, run: (session: SessionId, context: Context) => Promise<void>) {
	function ForSession({ session }: { readonly session: SessionId }) {
		const { t } = useMessages(messages);
		const action = useAction();
		const own = useWorkspace(session, NOTHING);
		const may = own.kind === "ready" && own.held.can.rename !== undefined;
		useCommand(write, may && !action.pending ? () => void action.run((ctx) => run(session, ctx)) : undefined);
		if (action.pending) return <output data-titles-writing="">{t("writing")}</output>;
		return action.error === undefined ? null : <ErrorLine text={action.error} />;
	}

	// Only a session's composer: the start screen's has none to rename.
	return function WriteTitleCommand({ where }: ComposerButtonProps) {
		return where.session === undefined ? null : <ForSession session={where.session} />;
	};
}
