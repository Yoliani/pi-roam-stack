// Where the previews in a chat's messages are drawn from. Pi has no place for a plugin inside a chat but its message
// box, and there only the ways to attach files are drawn without taking room. So this is one, which attaches nothing:
// Pi goes on to its own.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { AttacherProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { messages } from "./messages.ts";
import { SentPreviews } from "./sent.tsx";

export function Attacher({ where: { session, conversation }, report }: AttacherProps) {
	const { t } = useMessages(messages);
	const why = t("noAttach");
	useEffect(() => report({ kind: "none", why }), [report, why]);
	return session === undefined || conversation === undefined ? null : (
		<SentPreviews conversation={conversation} key={`${session}/${conversation}`} session={session} />
	);
}
