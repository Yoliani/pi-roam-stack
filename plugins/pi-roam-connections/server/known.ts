// What mails and files are called, learned from Google's answers, so that a question can name them. Kept in memory for
// the chat the answer went to, and for no other: a name says something about a mail too.
import { type About, NAMED, namedIn, type What } from "../about.ts";
import { isRecord } from "../json.ts";
import { plain } from "./directory.ts";

const MOST = 3000;
type Name = Omit<About, "field">;

/** What a tool answered, as fields. */
function dataOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
	if (isRecord(result.structuredContent)) return result.structuredContent;
	const [first] = Array.isArray(result.content) ? result.content : [];
	try {
		const read: unknown = isRecord(first) && typeof first.text === "string" ? JSON.parse(first.text) : undefined;
		if (isRecord(read)) return read;
	} catch {
		// Words, not fields.
	}
	return {};
}
const records = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);

export class Known {
	readonly #names = new Map<string, Name>();

	/** `args`: some answers don't repeat which file they are. */
	learn(
		session: string,
		tool: string,
		args: Readonly<Record<string, unknown>>,
		result: Readonly<Record<string, unknown>>,
	): void {
		if (session === "" || result.isError === true) return;
		const data = dataOf(result);
		const mail = (what: What, id: unknown, { date, sender, subject }: Record<string, unknown>) =>
			this.#put(session, what, id, { title: subject, from: sender, date });
		const file = (id: unknown, { modifiedTime, title }: Record<string, unknown>) =>
			this.#put(session, "file", id, { title, date: modifiedTime });
		const drive = ({ id, name }: Record<string, unknown>) => this.#put(session, "sharedDrive", id, { title: name });
		if (tool === "search_threads" || tool === "get_thread")
			for (const thread of tool === "get_thread" ? [data] : records(data.threads)) {
				const mails = records(thread.messages);
				for (const one of mails) mail("mail", one.id, one);
				const last = mails.at(-1);
				if (last) mail("thread", thread.id, last);
			}
		else if (tool === "get_message") mail("mail", data.id, data);
		else if (tool === "list_drafts" || tool === "get_draft")
			for (const draft of tool === "get_draft" ? [data] : records(data.drafts)) {
				mail("draft", draft.id, draft);
				mail("mail", draft.messageId, draft);
			}
		else if (tool === "search_files" || tool === "list_recent_files")
			for (const one of records(data.files)) file(one.id, one);
		else if (tool === "get_file_metadata" || tool === "download_file_content") file(data.id, data);
		else if (tool === "read_file_content") file(args.fileId, data);
		else if (tool === "list_shared_drives") for (const one of records(data.sharedDrives)) drive(one);
		else if (tool === "get_shared_drive_metadata") drive(data);
	}

	/** What a call is about, `undefined` when nothing here says it. */
	of(session: string, args: Readonly<Record<string, unknown>>): About | undefined {
		const field = namedIn(args);
		const name = field && this.#names.get(keyOf(session, NAMED[field], String(args[field])));
		return name && { field, ...name };
	}

	#put(session: string, what: What, id: unknown, given: { title?: unknown; from?: unknown; date?: unknown }): void {
		if (typeof id !== "string" || id === "") return;
		const key = keyOf(session, what, id);
		const before = this.#names.get(key);
		const title = plain(given.title, 200) || (before?.title ?? "");
		const from = plain(given.from, 200) || before?.from;
		const date = plain(given.date, 40) || before?.date;
		if (title === "" && !from) return;
		// The latest last: the oldest go first when there are too many.
		this.#names.delete(key);
		this.#names.set(key, { title, ...(from ? { from } : {}), ...(date ? { date } : {}) });
		for (const old of this.#names.keys()) {
			if (this.#names.size <= MOST) break;
			this.#names.delete(old);
		}
	}
}
const keyOf = (session: string, what: What, id: string) => JSON.stringify([session, what, id]);
