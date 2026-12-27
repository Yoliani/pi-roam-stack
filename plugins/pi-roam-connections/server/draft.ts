// A draft as it is now, read for the card and once more right before it goes out.
import { invalid } from "@earendil-works/pi-roam/v1";
import { isRecord } from "../json.ts";
import { type Mail, mailOfDraft } from "../mail.ts";
import { withheldIn } from "../withheld.ts";
import type { Read } from "./calls.ts";

/** What a tool answered, as fields. */
function fields(result: Record<string, unknown> | undefined): Record<string, unknown> {
	if (!result)
		throw invalid("args", "connections: Google asks a person before Pi may read this draft. Nothing was sent");
	if (result.isError !== true && !withheldIn(result)) {
		if (isRecord(result.structuredContent)) return result.structuredContent;
		const [first] = Array.isArray(result.content) ? result.content : [];
		try {
			const read: unknown = isRecord(first) && typeof first.text === "string" ? JSON.parse(first.text) : undefined;
			if (isRecord(read)) return read;
		} catch {
			// Not the fields.
		}
	}
	throw invalid("args", "connections: Pi can't read this draft. Nothing was sent");
}

export async function readDraft(draftId: string, account: string, read: Read): Promise<Mail> {
	const draft = fields(await read("get_draft", { draftId, messageFormat: "FULL_CONTENT" }));
	// Only the message says what is attached.
	const message = fields(await read("get_message", { messageId: draft.messageId, messageFormat: "PLAIN_TEXT" }));
	return mailOfDraft(draft, message, account);
}
