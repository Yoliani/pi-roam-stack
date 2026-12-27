// How calls to the services that come with the plugin are named. A field that isn't here shows under its own name.
import type { Card, CardField } from "../pack.ts";
import type { ServiceId } from "../services.ts";

const named = (path: string, en: string, de: string, es: string, more: Partial<CardField> = {}): CardField => ({
	path,
	label: { en, de, es },
	...more,
});
const MOST = named("pageSize", "At most", "Höchstens", "Como máximo", { minor: true });
const SEARCH = named("query", "Search for", "Suche nach", "Buscar");

const FIELDS: Readonly<Record<string, readonly CardField[]>> = {
	gmail: [
		SEARCH,
		named("to", "To", "An", "Para"),
		named("cc", "Cc", "Cc", "Cc"),
		named("bcc", "Bcc", "Bcc", "Cco"),
		named("subject", "Subject", "Betreff", "Asunto"),
		named("body", "Text", "Text", "Texto"),
		named("htmlBody", "Formatted text", "Formatierter Text", "Texto con formato"),
		named("threadId", "Conversation", "Unterhaltung", "Conversación"),
		named("messageId", "Mail", "Mail", "Correo"),
		MOST,
	],
	drive: [SEARCH, named("fileId", "File", "Datei", "Archivo"), MOST],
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
