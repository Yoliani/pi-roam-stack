// The harness button in a session's composer: a pick makes a conversation in the session's folder and opens it.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type SessionSide, SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { ConversationKind } from "../contract.ts";
import { HarnessMenu, type Where } from "../harness-button.tsx";

const session = ids.workspace("s1") as unknown as SessionId;
const made = ids.thing("made", ConversationKind);

/** The element `selector` matches, once it is there. */
const found = (selector: string) =>
	waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, `no ${selector}`);
		return element;
	});

let page: PageStandIns;
let opened: unknown[];

async function show(where: Where | undefined) {
	opened = [];
	page = await pageStandIns(
		{
			tree: {
				workspace: session,
				kind: ids.kind("pi.sessions.session"),
				name: "Session",
				makes: [{ kind: ConversationKind.name, makes: "thing" }] as never,
			},
			answers: () => ({ thing: made }),
			builtIns: ["things"],
		},
		context,
	);
	const side = { area: "a", open: (thing: unknown) => opened.push(thing) } as unknown as SessionSide;
	page.render(
		<SessionSideProvider value={side}>
			<HarnessMenu session={session} where={where} />
		</SessionSideProvider>,
	);
}
afterEach(() => page.close(context));

it("lists the harnesses, makes the one picked where the chat works, and opens it", async () => {
	await show({ machine: "vps" as never, folder: "/work" });
	await page.user.click(await found("[data-harness-button]"));
	await page.user.click(await found("[data-harness-pick=codex]:not([data-disabled])"));
	await waitFor(() => assert.deepEqual(opened, [made]));
	assert.match(JSON.stringify(page.log.calls), /"harness":"codex","machine":"vps","folder":"\/work"/);
	assert.equal(page.errors.length, 0);
});

it("makes nothing until it knows where the chat works", async () => {
	await show(undefined);
	await page.user.click(await found("[data-harness-button]"));
	await found("[data-harness-pick=codex][data-disabled]");
	assert.deepEqual(opened, []);
});
