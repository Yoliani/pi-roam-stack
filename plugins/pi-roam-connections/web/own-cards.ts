// How calls to the services that come with the plugin are named. A field that isn't here shows under its own name.
import type { Card, CardField } from "../pack.ts";
import type { ServiceId } from "../services.ts";

const named = (path: string, en: string, de: string, es: string, more: Partial<CardField> = {}): CardField => ({
	path,
	label: { en, de, es },
	...more,
});
const MINOR = { minor: true } as const;
const MOST = named("pageSize", "At most", "Höchstens", "Como máximo", MINOR);
const NEXT = named("pageToken", "Goes on after", "Macht weiter nach", "Continúa después de", MINOR);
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
		named("threadId", "Conversation ID", "ID der Unterhaltung", "ID de la conversación", MINOR),
		named("messageId", "Mail ID", "ID der Mail", "ID del correo", MINOR),
		named(
			"replyToMessageId",
			"Answers the mail with the ID",
			"Antwortet auf die Mail mit der ID",
			"Responde al correo con el ID",
			MINOR,
		),
		named("draftId", "Draft ID", "ID des Entwurfs", "ID del borrador", MINOR),
		named("includeTrash", "Also in the trash", "Auch im Papierkorb", "También en la papelera"),
		named("view", "Shown of each", "Gezeigt wird", "Se muestra", MINOR),
		named("messageFormat", "Format", "Format", "Formato", MINOR),
		MOST,
		NEXT,
	],
	drive: [
		SEARCH,
		named("includeComments", "With comments", "Mit Kommentaren", "Con comentarios"),
		named("fileId", "File ID", "ID der Datei", "ID del archivo", MINOR),
		named("sharedDriveId", "Shared drive ID", "ID der geteilten Ablage", "ID de la unidad compartida", MINOR),
		named("revisionId", "Version", "Version", "Versión", MINOR),
		named("exportMimeType", "As", "Als", "Como", MINOR),
		named("orderBy", "Order", "Reihenfolge", "Orden", MINOR),
		named("excludeContentSnippets", "Without pieces of text", "Ohne Textstücke", "Sin fragmentos de texto", MINOR),
		named(
			"snippetVerbosity",
			"Length of the pieces of text",
			"Länge der Textstücke",
			"Longitud de los fragmentos",
			MINOR,
		),
		MOST,
		NEXT,
	],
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
