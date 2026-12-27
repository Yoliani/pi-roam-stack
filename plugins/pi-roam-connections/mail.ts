// A mail as a person sees it before it goes out: everything the people who get it will get, or no mail at all.
import { arr, bool, invalid, type JsonObject, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { isRecord } from "./json.ts";

export const Mail = obj({
	from: str(),
	to: arr(str()),
	cc: arr(str()),
	bcc: arr(str()),
	subject: str(),
	text: str(),
	/** The plain version that goes along with a formatted draft, where it says something else. */
	plain: opt(str()),
	/** Their names. */
	attachments: arr(str()),
	/** Whether it goes into a conversation there is already. */
	reply: bool(),
	/** Which state of a draft it is: Gmail gives a draft a new one with every change. */
	draft: opt(str()),
});
export type Mail = Static<typeof Mail>;

/** The most a person is asked to read before saying yes. */
export const MAIL_MAX = 20_000;

const addresses = (description: string) => ({ type: "array", items: { type: "string" }, description });
/** What agents may give `send_message`: Google's own has more, which a person couldn't see on the card. */
export const SEND_TOOL = {
	description:
		"Sends one mail. The person sees it whole and decides; the call waits for them. Give the recipients, subject and body, or only draftId to send a draft as it is. To answer in a conversation, give replyThreadId and its subject. To forward, send a new mail with the text in it.",
	schema: {
		type: "object",
		additionalProperties: false,
		properties: {
			to: addresses("Plain addresses, such as user@example.com"),
			cc: addresses("Plain addresses"),
			bcc: addresses("Plain addresses"),
			subject: { type: "string" },
			body: { type: "string", description: "The text, plain: no Markdown, no HTML" },
			attachments: {
				type: "array",
				items: {
					type: "object",
					additionalProperties: false,
					required: ["filename", "mimeType", "content"],
					properties: {
						filename: { type: "string" },
						mimeType: { type: "string" },
						content: { type: "string", description: "Base64. For small files only" },
					},
				},
			},
			replyThreadId: { type: "string", description: "The conversation to answer in" },
			draftId: { type: "string", description: "A draft to send as it is. Give nothing else then" },
		},
	} as JsonObject,
} as const;

const no = (why: string) => invalid("args", `connections: ${why}. Nothing was sent`);

const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
/** Refuses what a person couldn't see on the card. Joined emoji need U+200D; text may break lines and set directions. */
function seen(value: string, what: string, but: RegExp): string {
	if (UNSEEN.test(value.replace(but, ""))) throw no(`${what} has characters a person can't see`);
	return value;
}
const inText = (value: string) => seen(value, "the text", /[\n\r\t\u00ad\u200c-\u200f]/g);
const inLine = (value: string, what: string) => seen(value, what, /\u200d/g);

const texts = (value: unknown, what: string): string[] => {
	if (value === undefined || value === null) return [];
	if (!Array.isArray(value) || !value.every((one) => typeof one === "string")) throw no(`${what} must be a list`);
	return value;
};
const text = (value: unknown, what: string): string => {
	if (value === undefined || value === null) return "";
	if (typeof value !== "string") throw no(`${what} must be text`);
	return value;
};

function checked(mail: Mail): Mail {
	const everyone = [...mail.to, ...mail.cc, ...mail.bcc];
	if (everyone.length === 0) throw no("the mail has no recipient");
	for (const one of [mail.from, ...everyone])
		if (!seen(one, "an address", /(?!)/g).includes("@")) throw no("an address isn't one");
	inLine(mail.subject, "the subject");
	for (const name of mail.attachments)
		if (inLine(name, "an attachment's name").trim() === "") throw no("every attachment needs a name");
	inText(mail.text);
	inText(mail.plain ?? "");
	if (JSON.stringify(mail).length > MAIL_MAX) throw no("the mail is too long to show the person before they say yes");
	return mail;
}

const NEW = new Set(["to", "cc", "bcc", "subject", "body", "attachments", "replyThreadId"]);
const PLAIN_ADDRESS = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+$/;

/** The mail `send_message` would send with these arguments, or a draft's id. Whatever wouldn't show is refused. */
export function mailIn(args: Readonly<Record<string, unknown>>, from: string): Mail | { readonly draftId: string } {
	const given = Object.keys(args);
	if (given.includes("draftId")) {
		const draftId = text(args.draftId, "draftId");
		if (given.length > 1 || draftId === "") throw no("give draftId alone, or the mail without it");
		return { draftId };
	}
	const other = given.find((name) => !NEW.has(name));
	if (other !== undefined) throw no("only to, cc, bcc, subject, body, attachments and replyThreadId can be given");
	const attachments = args.attachments ?? [];
	if (!Array.isArray(attachments)) throw no("attachments must be a list");
	const mail = checked({
		from,
		to: texts(args.to, "to"),
		cc: texts(args.cc, "cc"),
		bcc: texts(args.bcc, "bcc"),
		subject: text(args.subject, "subject"),
		text: text(args.body, "body"),
		attachments: attachments.map((one: unknown) => {
			if (!isRecord(one) || Object.keys(one).some((name) => !["filename", "mimeType", "content"].includes(name)))
				throw no("an attachment has a filename, a mimeType and its content, nothing else");
			if (!/^[\w+/-]*={0,2}$/.test(text(one.content, "content"))) throw no("an attachment's content must be base64");
			inLine(text(one.mimeType, "mimeType"), "an attachment's type");
			return text(one.filename, "filename");
		}),
		reply: text(args.replyThreadId, "replyThreadId") !== "",
	});
	if (![...mail.to, ...mail.cc, ...mail.bcc].every((one) => PLAIN_ADDRESS.test(one)))
		throw no("give plain addresses, such as user@example.com");
	return mail;
}

/** The mail a draft is now, from what Google says of the draft and of its message. */
export function mailOfDraft(
	draft: Readonly<Record<string, unknown>>,
	message: Readonly<Record<string, unknown>>,
	account: string,
): Mail {
	const id = text(draft.messageId, "messageId");
	if (id === "" || message.id !== id) throw no("Pi can't read this draft whole");
	const files = message.attachments ?? [];
	const ids = message.attachmentIds ?? [];
	if (!Array.isArray(files) || !Array.isArray(ids) || ids.length > files.length)
		throw no("Pi can't tell what is attached to this draft");
	const html = text(draft.htmlBody, "htmlBody");
	const plain = text(draft.plaintextBody, "plaintextBody");
	const shown = html === "" ? plain : textOf(html);
	if (shown === undefined)
		throw no("this draft has pictures or formatting Pi can't show the person. They can send it in Gmail");
	return checked({
		from: text(draft.sender, "sender") || account,
		to: texts(draft.toRecipients, "to"),
		cc: texts(draft.ccRecipients, "cc"),
		bcc: texts(draft.bccRecipients, "bcc"),
		subject: text(draft.subject, "subject"),
		text: shown,
		...(html === "" || words(plain) === "" || words(plain) === words(shown) ? {} : { plain }),
		attachments: files.map((one: unknown) => text(isRecord(one) ? one.filename : "", "filename")),
		reply: text(draft.threadId, "threadId") !== "" && draft.threadId !== id,
		draft: id,
	});
}
const words = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, "");

const PART =
	/<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'<>]+))?)*)\s*\/?>|([^<]+)|([\s\S])/gi;
const ATTRIBUTE = /([a-z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/gi;
const BLOCKS = new Set(["div", "p", "blockquote", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "br"]);
const INLINE = new Set(["a", "b", "strong", "i", "em", "u", "s", "span", "font", "wbr"]);
const STYLE =
	/^(?:\s*(?:margin|padding|border|color|background-color|font-size|font-weight|font-style|text-decoration|text-align|line-height|white-space)[a-z-]*\s*:[\s\w.,%#()-]{1,60}(?:;|$))*\s*$/i;
const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** A formatted mail's whole text, links with their address, or `undefined` when there is anything in it that wouldn't show. */
export function textOf(html: string): string | undefined {
	let out = "";
	let whole = true;
	const links: { readonly href: string; readonly at: number }[] = [];
	const decoded = (value: string) =>
		value.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]\w*));/gi, (_all, dec, hex, name) => {
			const code = dec ? Number(dec) : hex ? Number.parseInt(hex, 16) : 0;
			const char = name ? NAMED[name] : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
			if (char === undefined) whole = false;
			return char ?? "";
		});
	const line = () => {
		if (out !== "" && !out.endsWith("\n")) out += "\n";
	};
	for (const [, close, tag, attributes, words, stray] of html.matchAll(PART)) {
		if (stray !== undefined) return undefined;
		if (words !== undefined) {
			const next = decoded(words.replace(/\s+/g, " "));
			out += out === "" || out.endsWith("\n") ? next.trimStart() : next;
			continue;
		}
		const name = (tag ?? "").toLowerCase();
		if (!BLOCKS.has(name) && !INLINE.has(name)) return undefined;
		let href = "";
		for (const [, key = "", ...values] of (attributes ?? "").matchAll(ATTRIBUTE)) {
			const value = decoded(values.find((one) => one !== undefined) ?? "");
			const attribute = key.toLowerCase();
			if (name === "a" && attribute === "href" && /^(?:https?:\/\/|mailto:)\S+$/i.test(value)) href = value;
			else if (attribute === "dir" && /^(?:ltr|rtl|auto)$/.test(value)) continue;
			else if (attribute === "class" && /^(?:gmail_\w{1,30}\s*)*$/.test(value)) continue;
			else if (attribute === "style" && STYLE.test(value)) continue;
			else if (attribute === "target" && value === "_blank") continue;
			else return undefined;
		}
		if (name === "br") out += "\n";
		else if (BLOCKS.has(name)) line();
		if (name !== "a") continue;
		if (!close) links.push({ href, at: out.length });
		else {
			const link = links.pop();
			if (link?.href && out.slice(link.at).trim() !== link.href.replace(/^mailto:/i, "")) out += ` <${link.href}>`;
		}
	}
	// A link nobody closed goes on to the end: its address would be missing.
	return whole && links.length === 0 ? out.trim() : undefined;
}
