// How calls to the services that come with the plugin are named. A field that isn't here shows under its own name.
import type { Card, CardField } from "../pack.ts";
import type { ServiceId } from "../services.ts";

const named = (path: string, en: string, de: string, more: Partial<CardField> = {}): CardField => ({
	path,
	label: { en, de },
	...more,
});
const MOST = named("pageSize", "At most", "Höchstens", { minor: true });
const SEARCH = named("query", "Search for", "Suche nach");

const FIELDS: Readonly<Record<string, readonly CardField[]>> = {
	gmail: [
		SEARCH,
		named("to", "To", "An"),
		named("cc", "Cc", "Cc"),
		named("bcc", "Bcc", "Bcc"),
		named("subject", "Subject", "Betreff"),
		named("body", "Text", "Text"),
		named("htmlBody", "Formatted text", "Formatierter Text"),
		named("threadId", "Conversation", "Unterhaltung"),
		named("messageId", "Mail", "Mail"),
		MOST,
	],
	drive: [SEARCH, named("fileId", "File", "Datei"), MOST],
};

/** The card of a call without one from a pack. Its texts are never taken for Markdown: it names no server. */
export const ownCard = (service: ServiceId): Card | undefined =>
	FIELDS[service] && {
		title: "",
		host: "",
		heading: { en: service },
		names: ["subject", "query"],
		fields: [...FIELDS[service]],
	};
