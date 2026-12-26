// The harness button in a session's composer, in a page of a real browser: a pick makes a conversation in the
// session, where the chat works, and opens it. What opens it beside the chat is the session's frame: a recorder here.
// roam-test: server test/fake-harnesses.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { sessionOf } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type SessionSide, SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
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
