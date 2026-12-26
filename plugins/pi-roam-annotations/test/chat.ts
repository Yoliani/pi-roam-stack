// A real chat on a throwaway Pi, as a person has it in the coding app: a session with a scripted model, this plugin and
// those named beside it. For the full-page tests and the pictures.

import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type DESKTOP,
	ids,
	openPage,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";

export const FIELD = "[data-composer-field] [contenteditable]";
export const ACTION = "[data-annotations-action] button";
export const FORM = "[data-annotations-form]";
export const LIST = "[data-annotations-list]";

export const PLAN = `Here is the plan for the export.

1. Read the orders in pages of 500.
2. Write them as CSV.
3. Mail the file to the person who asked.

Each page is one query:

\`\`\`ts
const page = await orders.after(cursor, 500);
await file.append(page.map(toRow));
\`\`\`

| Format | Size |
| --- | --- |
| CSV | 12 MB |
| JSON | 40 MB |

The file is kept for a day. After a day it is deleted.`;

export const SECOND = "Done. The export runs in the background, and the button says **Preparing…** meanwhile.";

type Options = {
	readonly viewport: typeof DESKTOP;
	readonly script: readonly string[];
	readonly colorScheme?: "light" | "dark";
	/** Folders of plugins to load beside this one. */
	readonly beside?: readonly string[];
	readonly allowWarnings?: string;
	/** The model writes this many tokens a second, so a page sees an answer while it is written. */
	readonly pace?: number;
	/** The model answers with the text of the last message it got, instead of a script's `ECHO`. */
	readonly echo?: true;
};

export async function openChat({ beside = [], script, pace, echo, ...options }: Options) {
	const temporary = await mkdtemp(join(tmpdir(), "annotations-"));
	const own = await Promise.all(
		[resolve(import.meta.dirname, ".."), ...beside].map((folder) => pluginCopy(folder, temporary)),
	);
	const model =
		pace === undefined && echo === undefined
			? { plugins: [TEST_MODEL_PROVIDER, ...own] }
			: { plugins: own, shipped: [await ownModel(join(temporary, "model"), pace)] };
	const page = await openPage(
		{
			...options,
			...model,
			as: (server, ctx) => person(server, { name: "Sam", role: "admin" }, ctx),
			idleMs: 60_000,
		},
		context,
	);
	const { browser, server } = page;
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
	const makeSession = (name: string, workspace: WorkspaceId = pi) =>
		server.host.root(async (ctx) => {
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
			const by = { kind: "person", person: page.as.person } as const;
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace, name, input, by }, ctx))
				.workspace;
		}, context);
	const open = async (session: WorkspaceId) => {
		await page.open(`/at/w/${session}?app=${CodingApp}`);
		await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
	};
	/** Says `words` and waits until `answers` answers are whole. */
	const say = async (words: string, answers: number) => {
		await browser.type(FIELD, words);
		await browser.click("[data-composer-send]");
		await browser.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === ${answers}`);
		await browser.wait(`document.querySelectorAll("[data-transcript-answer-foot]").length === ${answers}`);
	};
	/** Selects from the start of `from` to the end of `to` in the chat, the `nth` place of each (from 0). */
	const select = async (from: string, to = from, nth = 0) => {
		// As a person comes there: with the wheel, which tells Pi's list to leave its end.
		const chatBox = await browser.box("[data-transcript-scroller]");
		const middle = { x: chatBox.x + chatBox.width / 2, y: chatBox.y + chatBox.height / 2 };
		await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", ...middle, deltaX: 0, deltaY: -40 });
		await browser.evaluate(`(async () => {
			// Found anew each time: an answer being written changes its elements.
			const place = () => {
				const walker = document.createTreeWalker(document.querySelector("[data-transcript]"), NodeFilter.SHOW_TEXT);
				const nodes = [];
				let text = "";
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					nodes.push({ node, at: text.length });
					text += node.data;
				}
				const find = (words) => {
					let at = text.indexOf(words);
					for (let left = ${nth}; left > 0; left--) at = text.indexOf(words, at + 1);
					if (at < 0) throw new Error("not in the chat: " + words);
					return at;
				};
				const start = find(${JSON.stringify(from)});
				const end = find(${JSON.stringify(to)}) + ${to.length};
				const first = nodes.findLast(({ at }) => at <= start);
				const last = nodes.findLast(({ at }) => at < end);
				return [first.node, start - first.at, last.node, end - last.at];
			};
			const list = document.querySelector("[data-transcript-scroller]");
			for (let tries = 0; tries < 20; tries++) {
				const line = place()[0].parentElement;
				const { top, bottom } = line.getBoundingClientRect();
				if (top < 60 || bottom > innerHeight / 2) {
					line.scrollIntoView({ block: "center" });
					list.scrollTop -= 4 * tries;
				}
				// A quiet headless page may stop its frames.
				await new Promise((done) => setTimeout(done, 20));
			}
			getSelection().setBaseAndExtent(...place());
		})()`);
	};
	/** Comments on what is selected. */
	const comment = async (text: string) => {
		await browser.settled(ACTION);
		await browser.click(ACTION);
		await browser.settled(FORM);
		await browser.type(`${FORM} textarea`, text);
		await browser.click(`${FORM} button:last-of-type`);
		await browser.wait(`document.querySelector(${JSON.stringify(FORM)}) === null`);
	};
	/** The words marked in the chat. */
	const marked = () =>
		browser.evaluate<string[]>(
			`[...(CSS.highlights.get("edgardo-annotations") ?? [])].map((range) => range.toString())`,
		);
	const close = async () => {
		await page.close(context);
		await rm(temporary, { recursive: true, force: true });
	};
	return { ...page, pi, makeSession, openSession: open, say, select, comment, marked, close };
}

export const ECHO = "ECHO";

/** The test's model provider in `folder`, writing `pace` tokens a second and answering `ECHO` with what it got. */
async function ownModel(folder: string, pace: number | undefined): Promise<string> {
	await cp(TEST_MODEL_PROVIDER, folder, { recursive: true });
	const file = join(folder, "worker.ts");
	let code = await readFile(file, "utf8");
	const change = (from: string, to: string) => {
		if (!code.includes(from)) throw new Error("the test model provider changed");
		code = code.replace(from, () => to);
	};
	if (pace !== undefined)
		change(
			"fauxProvider({ provider: FAUX_PROVIDER })",
			`fauxProvider({ provider: FAUX_PROVIDER, tokensPerSecond: ${pace} })`,
		);
	const got = `const last = context.messages.findLast(({ role }) => role === "user")?.content ?? "";
			const got = typeof last === "string" ? last : last.map((part) => ("text" in part ? part.text : "")).join("\\n");`;
	change("faux.setResponses([answerOf(", `${got}\n\t\t\tfaux.setResponses([answerOf(`);
	change(
		'?? "ok")]);',
		`?? "ok")].map((each) => (JSON.stringify(each).includes('"${ECHO}"') ? fauxAssistantMessage("\`\`\`\\n" + got + "\\n\`\`\`") : each)));`,
	);
	await writeFile(file, code);
	return folder;
}
