// A captain's Decisions: a document people read and edit, one line for each, the newest first. The captain adds a line
// through `decide`, so the date and the chat's link are the server's, and looks some up through `decisions`: the whole
// page never has to be read. A person's typing meanwhile is kept.

import {
	type Ctx,
	foldName,
	forbidden,
	isChordError,
	type PiRoamPrincipal,
	PublicBase,
	type SessionId,
	until,
	type WorkspaceId,
	wordsOf,
} from "@earendil-works/pi-roam/v1";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { nameOf } from "./members.ts";
import { captainsPlugin } from "./plugin.ts";
import { CaptainStore } from "./store.ts";
import { DECISIONS } from "./texts.ts";

type Root = Ctx<PiRoamPrincipal>;
type By = Parameters<typeof makeThing>[2]["by"];

/** The most a look answers. */
const SHOWN = { lines: 15, characters: 6_000 } as const;

/**
 * The Decisions of captain `captain`, made now if it never had any: one from before 0.12.0 gets them so. One a person
 * deleted stays deleted, as its id stays stored.
 */
export async function decisionsOf(captain: WorkspaceId, by: By, root: Root): Promise<DocumentId> {
	const store = await root.get(CaptainStore, {});
	const known = (await store.of({ captain }, root))?.decisions ?? "";
	if (known !== "") return known;
	const made = {
		...{ workspace: captain, name: DECISIONS.name, input: { markdown: DECISIONS.markdown }, by },
		key: `${captainsPlugin.name}:${captain}:decisions`,
	};
	const { thing } = await makeThing(await root.get(Things, {}), DocumentKind, made, root);
	await store.setDecisions({ captain, decisions: thing }, root);
	return thing;
}

/** `text` on one line, so that it stays one decision. */
const line = (text: string) => text.replace(/\s+/g, " ").trim();

/** The decisions in `markdown`, as they stand there. */
const linesOf = (markdown: string) => markdown.split("\n").filter((each) => /^[-*] /.test(each));

/** `markdown` with `added` as its newest line, as the one edit that makes it so. */
export function withNewest(markdown: string, added: string): { readonly old: string; readonly new: string } {
	const first = markdown.search(/^[-*] /m);
	const at = first === -1 ? markdown.length : first;
	const head = markdown.slice(0, at);
	const before = head === "" || head.endsWith("\n") ? head : `${head}\n`;
	// What an edit replaces stands there once: the head does, or else the whole.
	const isOnce = head !== "" && markdown.indexOf(head, 1) === -1;
	return isOnce
		? { old: head, new: `${before}${added}\n` }
		: { old: markdown, new: `${before}${added}\n${markdown.slice(at)}` };
}

/** Where a page of this Pi starts: its public address, else the one it listens at, which works on its own machine. */
async function baseOf(runtime: ServerRuntime, root: Root): Promise<string> {
	const base = await until((await root.get(PublicBase, {})).base, () => true, root);
	const at = runtime.listening();
	return (base ?? (at === undefined ? "" : `http://127.0.0.1:${at.port}`)).replace(/\/$/, "");
}

/** Adds what a person decided in `chat` to the Decisions of captain `captain`; the same words again add nothing. */
export async function decide(
	runtime: ServerRuntime,
	captain: WorkspaceId,
	{ what, why, chat, by }: { readonly what: string; readonly why: string; readonly chat: SessionId; readonly by: By },
	root: Root,
): Promise<void> {
	const name = line(await nameOf(chat, root)).replace(/[[\]\\]/g, " ");
	const base = await baseOf(runtime, root);
	const where = base === "" ? name : `[${name}](${base}/at/w/${chat})`;
	const today = new Date();
	const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, "0"));
	const said = `- **${line(what)}**`;
	const added = `${said}${line(why) === "" ? "" : ` ${line(why)}`} (${day.join("-")}, ${where})`;
	const document = await onDecisions(captain, by, root);
	for (let tries = 1; ; tries++) {
		const { markdown } = await document.readText({}, root);
		if (linesOf(markdown).some((each) => each.startsWith(said))) return;
		try {
			if (markdown === "") await document.writeText({ markdown: `${added}\n` }, root);
			else await document.edit({ edits: [withNewest(markdown, added)] }, root);
			return;
		} catch (error) {
			// Somebody typed right there meanwhile: read anew.
			if (!isChordError(error, "invalid") || tries === 3) throw error;
		}
	}
}

/** Decisions of captain `captain` with most of the words of `about`, or the newest; how many there are in all. */
export async function lookUp(captain: WorkspaceId, about: string, by: By, root: Root) {
	const { markdown } = await (await onDecisions(captain, by, root)).readText({}, root);
	const all = linesOf(markdown);
	return { decisions: matching(all, about), total: all.length };
}

/** Those of `all`, the newest first, that have a word of `about`, those with the most first; without words: all. */
export function matching(all: readonly string[], about: string): string[] {
	// A short word is in every line; one cut at six letters also finds its other endings.
	const words = wordsOf(about)
		.filter((word) => word.length > 2)
		.map((word) => word.slice(0, 6));
	const found = all
		.map((text) => {
			const has = wordsOf(foldName(text.replace(/\]\([^)]*\)/g, "]")));
			return { text, score: words.filter((word) => has.some((each) => each.startsWith(word))).length };
		})
		.filter(({ score }) => words.length === 0 || score > 0)
		.sort((a, b) => b.score - a.score);
	const shown: string[] = [];
	let room: number = SHOWN.characters;
	for (const { text } of found.slice(0, SHOWN.lines)) {
		room -= text.length;
		if (room < 0 && shown.length > 0) break;
		shown.push(text);
	}
	return shown;
}

async function onDecisions(captain: WorkspaceId, by: By, root: Root) {
	const thing = await decisionsOf(captain, by, root);
	try {
		// As the server: every tick is its own.
		const document = await root.get(DocumentKind.contract, { workspace: captain, thing });
		await (document as Required<typeof document>).readText({}, root);
		return document as Required<typeof document>;
	} catch (error) {
		if (!isChordError(error, "forbidden") && !isChordError(error, "gone")) throw error;
		throw forbidden("captains: a person deleted your Decisions, so nothing is kept there");
	}
}
