// The make form: which harness, and the folder it works in. Its model is chosen in the conversation, which lists the
// ones the person's account offers.

import { Input, SegmentedControl, Stack } from "@earendil-works/elanor-react";
import { type MakeProps, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { CONVERSATION_IDS, type ConversationHarness, HARNESSES } from "./harnesses.ts";
import { messages } from "./messages.ts";

export function ConversationMake({ onState, prefill }: MakeProps<{ harness: ConversationHarness; folder: string }>) {
	const { t } = useMessages(messages);
	const [harness, setHarness] = useState<ConversationHarness>(prefill?.harness ?? "claude-code");
	const [folder, setFolder] = useState(prefill?.folder ?? "");
	useMakeState(
		onState,
		() =>
			folder.trim() === ""
				? { kind: "missing", line: t("folderMissing") }
				: { kind: "ready", input: { harness, folder: folder.trim() } },
		[harness, folder, t],
	);
	return (
		<Stack gap="small">
			<SegmentedControl.Root<ConversationHarness>
				aria-label={t("harness")}
				onValueChange={([next]) => {
					if (next !== undefined) setHarness(next);
				}}
				value={[harness]}
			>
				{CONVERSATION_IDS.map((id) => (
					<SegmentedControl.Item data-harness={id} key={id} value={id}>
						{HARNESSES[id].title}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			<Input
				aria-label={t("folder")}
				onChange={(event) => setFolder(event.currentTarget.value)}
				placeholder={t("folder")}
				value={folder}
			/>
		</Stack>
	);
}
