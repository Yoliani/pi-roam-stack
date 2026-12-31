// The harness button of a session's composer, in a page of a real browser: what it asks before it changes who works, and
// that the row it stands in stays tidy.
// roam-test: server test/fake-harnesses.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	Composer,
	ComposerFooterView,
	type SessionSide,
	SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { HarnessMenu, type HarnessMenuProps } from "../harness-button.tsx";

/** The element `selector` matches, once it is there. */
const found = (selector: string) =>
	waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, `no ${selector}`);
		return element;
	});

/** The menu alone: what it was asked to go on with, in order. */
async function show(props: Partial<HarnessMenuProps>) {
	const page = await componentPage({
		as: "editor",
		builtIns: ["things", "preferences", "environments", "mentions", "sessions", "transcript"],
	});
	const asked: string[] = [];
	page.render(
		<HarnessMenu
			back="Opus 5.6"
			harness={undefined}
			isBusy={false}
			isNew={false}
			onSwitch={async (to) => {
				asked.push(to ?? "pi");
				return undefined;
			}}
			{...props}
		/>,
	);
	return { page, asked };
}
const words = (selector: string) => document.querySelector<HTMLElement>(selector)?.innerText ?? "";

it("says what going on with a harness does before it does it, and does nothing until then", async () => {
	const { page, asked } = await show({});
	await page.user.click(await found("[data-harness-button]"));
	await found("[data-harness-pick=codex]");
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-harness-pick]")].map(({ innerText }) => innerText),
		["Pi · works here", "Claude Code", "Codex", "OpenCode", "Antigravity", "Devin"],
	);
	await page.user.click(await found("[data-harness-pick=codex]"));
	await found("[data-harness-switch=codex]");
	const said = words("[data-harness-switch=codex]");
	assert.match(said, /told the messages and answers of this chat, not what tools gave/);
	assert.match(said, /your ChatGPT plan/);
	assert.match(said, /It may work without asking/);
	assert.deepEqual(asked, []);
	await page.user.click(await page.screen.findByRole("button", { name: "Go on with Codex" }));
	await waitFor(() => assert.deepEqual(asked, ["codex"]));
	await waitFor(() => assert.ok(document.querySelector("[data-harness-switch]") === null));
});

it("goes back to Pi with the model it had, and says so", async () => {
	const { page, asked } = await show({ harness: "claude-code" });
	assert.equal((await found("[data-harness-button]")).innerText, "Claude Code");
	await page.user.click(await found("[data-harness-button]"));
	await page.user.click(await found("[data-harness-pick=pi]"));
	await found("[data-harness-switch=pi]");
	assert.match(words("[data-harness-switch=pi]"), /with Opus 5\.6.*also what Claude Code said and did/s);
	await page.user.click(await page.screen.findByRole("button", { name: "Cancel" }));
	await waitFor(() => assert.ok(document.querySelector("[data-harness-switch]") === null));
	assert.deepEqual(asked, []);
});

it("asks nothing in a chat without a message, and waits while one works", async () => {
	const { page, asked } = await show({ isNew: true });
	await page.user.click(await found("[data-harness-button]"));
	await page.user.click(await found("[data-harness-pick=opencode]"));
	await waitFor(() => assert.deepEqual(asked, ["opencode"]));
	assert.ok(document.querySelector("[data-harness-switch]") === null);
	page.render(<HarnessMenu back="Opus" harness="codex" isBusy isNew={false} onSwitch={async () => undefined} />);
	await waitFor(() => assert.equal(words("[data-harness-button]"), "Codex"));
	await page.user.click(await found("[data-harness-button]"));
	await found("[data-harness-pick=pi][data-disabled]");
});

it("shows only who works where it can't be changed", async () => {
	await show({ harness: "codex", onSwitch: undefined });
	assert.equal((await found("[data-harness-is=codex]")).innerText, "Codex");
	assert.ok(document.querySelector("[data-harness-button]") === null);
});

const PHONES = [360, 402, 430] as const;
const phone = (width: number) => ({ width, height: 874, phone: true });
const DESKTOP = { width: 1280, height: 900, phone: false };

/**
 * Pi's own message box with its own row below the field, this plugin's part in it as in a session. The model picker, the
 * place's icon and the figures are stand-ins of their usual widths, marked as Pi's are: the real ones need a worker.
 */
function Box({
	workspace,
	session,
	model,
	harness,
}: {
	workspace: WorkspaceId;
	session: SessionId;
	model: string;
	harness: HarnessMenuProps["harness"];
}) {
	const [footer] = useState(() => (
		<>
			{/* As the composer draws a part of its footer. */}
			<span style={{ display: "contents" }}>
				<HarnessMenu back="x" harness={harness} isBusy={false} isNew onSwitch={async () => undefined} />
			</span>
			<ComposerFooterView
				BuiltIn={() => null}
				figures={
					<div data-composer-figures="" style={{ flex: "none", inlineSize: 119, font: "12px/24px sans-serif" }}>
						$0.11
					</div>
				}
				location={
					<span data-place="" style={{ flex: "none", alignSelf: "center", inlineSize: 24, blockSize: 24 }} />
				}
				pickers={
					<button data-providers-picker="pick" style={NAME} type="button">
						{model}
					</button>
				}
			/>
		</>
	));
	const where = { workspace, session, conversation: "1" as ConversationKey };
	return <Composer draft="test" footer={footer} send={async () => undefined} slots={[]} where={where} />;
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

/** `column`: how wide the chat is where a sidebar or a tab stands beside it; left out, as wide as the window. */
async function boxAt(width: number, model: string, column?: number, harness?: HarnessMenuProps["harness"]) {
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
			<div style={{ inlineSize: column }}>
				<Box harness={harness} model={model} session={session} workspace={session} />
			</div>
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

it("keeps the two tidy lines in a chat as narrow as a phone beside a sidebar", async () => {
	await boxAt(768, LONG, 446);
	assert.deepEqual(lines([BUTTON, NAMED, PLACE, FIGURES]), [
		[BUTTON, NAMED],
		[PLACE, FIGURES],
	]);
	const box = inside();
	assert.ok(rect(PLACE).left - box.left <= 8, "from edge to edge");
});

it("shows a harness by its logo alone where the chat is narrowest, its name still said", async () => {
	const page = await boxAt(320, LONG, undefined, "claude-code");
	const button = document.querySelector<HTMLElement>(BUTTON)!;
	assert.equal(button.innerText.trim(), "");
	assert.match(button.getAttribute("aria-label") ?? "", /Claude Code/);
	// Where its permissions push the model to the second line, the place and the figures still fit beside it.
	const row = document.querySelector("[data-composer-footer]")!.getBoundingClientRect();
	const second = [NAMED, PLACE, FIGURES].map((part) => rect(part).width).reduce((sum, width) => sum + width);
	assert.ok(second <= row.width, `${second} px in ${row.width}`);
	await page.setViewport(phone(360));
	await waitFor(() => assert.equal(button.innerText.trim(), "Claude Code"));
});
