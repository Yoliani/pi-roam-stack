// The make form: the folder Antigravity works in. Its model is chosen in the conversation, which lists the account's.

import { Input } from "@earendil-works/elanor-react";
import { type MakeProps, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

export function ConversationMake({ onState, prefill }: MakeProps<{ folder: string }>) {
	const { t } = useMessages(messages);
	const [folder, setFolder] = useState(prefill?.folder ?? "");
	useMakeState(
		onState,
		() =>
			folder.trim() === ""
				? { kind: "missing", line: t("folderMissing") }
				: { kind: "ready", input: { folder: folder.trim() } },
		[folder, t],
	);
	return (
		<Input
			aria-label={t("folder")}
			onChange={(event) => setFolder(event.currentTarget.value)}
			placeholder={t("folder")}
			value={folder}
		/>
	);
}
