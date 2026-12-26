// The harness button in a session's composer, in a page of a real browser: a pick makes a conversation in the
// session, where the chat works, and opens it. What opens it beside the chat is the session's frame: a recorder here.
// roam-test: server test/fake-harnesses.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	Composer,
	ComposerFooterView,
	type SessionSide,
	SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { ConversationKind } from "../contract.ts";
import { HarnessMenu, type Where } from "../harness-button.tsx";

/** The element `selector` matches, once it is there. */
const found = (selector: string) =>
	waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, `no ${selector}`);
		return element;
	});

/** The makes the page asked for. */
const makes = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "makeThing").map(({ args }) => args[0]);

/** The button in a session of the reader's, the chat working at `where`; `opened`: what it opened beside the chat. */
async function show(where: Where | undefined) {
	const page = await componentPage({
		as: "editor",
		builtIns: ["things", "preferences", "environments", "mentions", "sessions", "transcript"],
	});
	const by = { kind: "person", person: page.person } as const;
	const made = { kind: SessionWorkspace.name, workspace: page.team, name: "Session", input: {}, by };
	const session = await page.things.makeWorkspace(made);
	const opened: unknown[] = [];
	const side: SessionSide = { area: "a", open: (thing: unknown) => void opened.push(thing) };
	page.render(
		<SessionSideProvider value={side}>
			<HarnessMenu session={sessionOf(session)} where={where} />
		</SessionSideProvider>,
	);
	const conversations = async () =>
		(await page.things.placesIn(session))
			.filter(({ kind }) => kind === ConversationKind.name)
			.map(({ thing }) => thing);
	return { page, opened, conversations };
}

it("lists the harnesses, makes the one picked where the chat works, and opens it", async () => {
	const { page, opened, conversations } = await show({ machine: "vps" as MachineId, folder: "/work" });
	await page.user.click(await found("[data-harness-button]"));
	await found("[data-harness-pick=codex]:not([data-disabled])");
	assert.deepEqual(
		[...document.querySelectorAll("[data-harness-pick]")].map(({ textContent }) => textContent),
		["Claude Code", "Codex", "OpenCode", "Antigravity"],
	);
	await page.user.click(await found("[data-harness-pick=codex]"));
	await waitFor(() => assert.equal(opened.length, 1));
	assert.deepEqual(makes(page), [
		{
			kind: ConversationKind.name,
			name: "Codex",
			input: { harness: "codex", machine: "vps", folder: "/work" },
		},
	]);
	assert.deepEqual(opened, await conversations());
});

it("makes nothing until it knows where the chat works", async () => {
	const { page, opened, conversations } = await show(undefined);
	await page.user.click(await found("[data-harness-button]"));
	await found("[data-harness-pick=codex][data-disabled]");
	await page.loaded();
	assert.deepEqual([makes(page), opened, await conversations()], [[], [], []]);
});

const PHONES = [360, 402, 430] as const;
const phone = (width: number) => ({ width, height: 874, phone: true });
const DESKTOP = { width: 1280, height: 900, phone: false };

/**
 * Pi's own message box with its own row below the field, this plugin's part in it as in a session. The model picker, the
 * place's icon and the figures are stand-ins of their usual widths, marked as Pi's are: the real ones need a worker.
 */
function Box({ workspace, session, model }: { workspace: WorkspaceId; session: SessionId; model: string }) {
	const [footer] = useState(() => (
		<ComposerFooterView
			BuiltIn={() => null}
			figures={
				<div data-composer-figures="" style={{ flex: "none", inlineSize: 119, font: "12px/24px sans-serif" }}>
					$0.11
				</div>
			}
			location={<span data-place="" style={{ flex: "none", alignSelf: "center", inlineSize: 24, blockSize: 24 }} />}
			pickers={
				<button data-providers-picker="pick" style={NAME} type="button">
					{model}
				</button>
			}
		/>
	));
	const where = { workspace, session, conversation: "1" as ConversationKey };
	return <Composer draft="test" footer={footer} send={async () => undefined} where={where} />;
}
const NAME = {
	flex: "0 1 auto",
	minInlineSize: 0,
	paddingInline: 8,
	border: 0,
	font: "14px/22px sans-serif",
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
} as const;
const SHORT = "Opus 5.6 (Claude Code) Max";
const LONG = "Gemini 3.5 Flash Experimental Preview 12-2026 (Antigravity) High";

const rect = (selector: string) => {
	const element = document.querySelector<HTMLElement>(`[data-composer-footer] ${selector}`);
	assert.ok(element !== null, `no ${selector}`);
	return element.getBoundingClientRect();
};
/** Which of `selectors` stand on one line, line by line. */
const lines = (selectors: readonly string[]): string[][] => {
	const found: { middle: number; on: string[] }[] = [];
	for (const selector of selectors) {
		const { top, bottom } = rect(selector);
		const middle = (top + bottom) / 2;
		const line = found.find((each) => Math.abs(each.middle - middle) <= 3);
		if (line === undefined) found.push({ middle, on: [selector] });
		else line.on.push(selector);
	}
	return found.sort((a, b) => a.middle - b.middle).map(({ on }) => on);
};
const NAMED = "[data-providers-picker]";
const PLACE = "[data-place]";
const FIGURES = "[data-composer-figures]";
/** Nothing stands out of the message box, but for the room Pi gives a control's fill. */
const inside = () => {
	const box = document.querySelector("[data-composer-field]")!.getBoundingClientRect();
	for (const selector of [NAMED, PLACE, FIGURES]) {
		const { left, right } = rect(selector);
		assert.ok(left >= box.left - 7 && right <= box.right + 7, `${selector}: ${left} to ${right}`);
	}
	assert.ok(document.documentElement.scrollWidth <= innerWidth);
	return box;
};

async function boxAt(width: number, model: string) {
	const page = await componentPage({
		as: "editor",
		builtIns: ["things", "preferences", "environments", "mentions", "sessions", "transcript"],
		viewport: width === DESKTOP.width ? DESKTOP : phone(width),
	});
	const by = { kind: "person", person: page.person } as const;
	const made = { kind: SessionWorkspace.name, workspace: page.team, name: "Session", input: {}, by };
	const session = sessionOf(await page.things.makeWorkspace(made));
	const side: SessionSide = { area: "a", open: () => undefined };
	page.render(
		<SessionSideProvider value={side}>
			<Box model={model} session={session} workspace={session} />
		</SessionSideProvider>,
	);
	await found("[data-composer-footer] [data-harness-button]");
	await page.loaded();
	return page;
}
const BUTTON = "[data-harness-button]";

for (const width of PHONES)
	it(`keeps the row under the message box to two tidy lines on a phone of ${width} px`, async () => {
		await boxAt(width, LONG);
		assert.deepEqual(lines([BUTTON, NAMED, PLACE, FIGURES]), [
			[BUTTON, NAMED],
			[PLACE, FIGURES],
		]);
		const name = document.querySelector<HTMLElement>(NAMED)!;
		assert.ok(name.scrollWidth > name.clientWidth, "the model's name gives way");
		const box = inside();
		// The second line runs from edge to edge, as the first does.
		assert.ok(rect(PLACE).left - box.left <= 8, `${rect(PLACE).left}`);
		assert.ok(box.right - rect(FIGURES).right <= 8);
	});

it("keeps it to one line where it fits, on a phone and on a desktop", async () => {
	const page = await boxAt(430, "Opus 5.6");
	const all = [BUTTON, NAMED, PLACE, FIGURES];
	assert.deepEqual(lines(all), [all]);
	inside();
	await page.setViewport(DESKTOP);
	await waitFor(() => assert.ok(rect(FIGURES).left > 600));
	assert.equal(lines([NAMED, FIGURES]).length, 1);
	// As it was: the place's icon stands with the figures.
	assert.ok(rect(FIGURES).left - rect(PLACE).right < 12);
});

it("has as much room after its bar as before it on a phone", async () => {
	await boxAt(402, SHORT);
	const bar = rect(`span:has(> ${BUTTON}) > [aria-hidden]`);
	const mark = rect(`${BUTTON} svg`);
	const name = rect(NAMED).left + NAME.paddingInline;
	const [before, after] = [bar.left - mark.right, name - bar.right];
	assert.ok(Math.abs(before - after) <= 2, `${before} before, ${after} after`);
});
