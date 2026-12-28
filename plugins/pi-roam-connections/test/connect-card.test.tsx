// The card an agent gets a person when it needs a service: what it says, that connecting takes the person's choice, and
// that a sign-in started from it is this card's alone.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT, type RequestId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { BEARER } from "../added.ts";
import { Mine } from "../contract.ts";
import { ConnectDescription, ConnectForm } from "../web/connect-card.tsx";

const FILE = JSON.stringify({ installed: { client_id: "a.apps.googleusercontent.com", client_secret: "s" } });
const realOpen = window.open;
afterEach(() => {
	window.open = realOpen;
});

async function card(
	input: object,
	more: object = {},
	before?: (page: Awaited<ReturnType<typeof componentPage>>) => Promise<unknown>,
) {
	const page = await componentPage({ as: "editor" });
	await before?.(page);
	const done: unknown[] = [];
	const props = {
		request: "r1" as RequestId,
		input,
		canAnswer: true,
		pending: false,
		failed: false,
		status: "open",
		answer: async (value: unknown) => void done.push(value),
		decline: async () => void done.push("no"),
		...more,
	} as unknown as Parameters<typeof ConnectForm>[0];
	page.render(
		<>
			<h3>
				<ConnectDescription input={props.input} />
			</h3>
			<ConnectForm {...props} />
		</>,
	);
	return { page, done, screen: page.screen, user: page.user };
}

it("says which service, what the agent may do there at first, and that it sees nothing of the sign-in", async () => {
	const { done, screen, user } = await card({ service: "Gmail" });
	await screen.findByRole("heading", { name: "Your agent would like to use Gmail" });
	await screen.findByText(/Your agent sees none of that/);
	screen.getByText("At first your agent asks before each search and each mail, may write drafts, and can't send.");
	await user.click(screen.getByRole("button", { name: "Not now" }));
	await waitFor(() => assert.deepEqual(done, ["no"]));
});

it("asks who may use the account first, and starts the sign-in for this card alone", async () => {
	let opened = 0;
	window.open = (() => {
		opened++;
		return { closed: false, opener: null, location: { href: "" }, close() {} };
	}) as unknown as typeof window.open;
	const { done, page, screen, user } = await card({ service: "Gmail" });
	await user.click(await screen.findByRole("button", { name: "Connect Gmail" }));
	assert.equal(screen.getByRole("radio", { name: /Only me/ }).getAttribute("aria-checked"), "true");
	screen.getByText(/Others can open this chat\. With Only me/);
	await user.click(screen.getByRole("button", { name: "Continue to Google" }));
	const sheet = within(await screen.findByRole("dialog", { name: "Set up Google once" }));
	assert.equal(opened, 0, "nothing opens before the press");
	const clipboardData = new DataTransfer();
	clipboardData.setData("text", FILE);
	const field = sheet.getByRole("textbox", { name: "or paste its contents" });
	field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
	await user.click(sheet.getByRole("button", { name: "Continue to Google" }));
	await screen.findByText(/Go on in the Google window/);
	assert.equal(opened, 1);
	const signIn = await page.host.root(async (ctx) => (await ctx.get(Mine, {})).signIn.value, BACKGROUND_CONTEXT);
	assert.deepEqual([signIn?.asked, signIn?.status, signIn?.thing], ["r1", "working", ""]);
	await user.click(screen.getByRole("button", { name: "Cancel" }));
	await screen.findByRole("button", { name: "Continue to Google" });
	assert.deepEqual(done, []);
});

it("takes only an account that works for one the agent could go on with", async () => {
	const url = "https://mcp.notion.com/mcp";
	const { screen } = await card({ service: "Notion" }, {}, (page) =>
		page.host.root(async (ctx) => {
			const notion = {
				service: "added-notion",
				title: "Notion",
				url,
				from: "",
				signIn: "none",
				header: BEARER,
			} as const;
			await (await ctx.get(Mine, {})).add(notion, ctx);
		}, BACKGROUND_CONTEXT),
	);
	// It can't be reached in this test, so it isn't taken for connected.
	await screen.findByRole("button", { name: "Connect Notion" });
	assert.ok(screen.queryByRole("button", { name: "Go on" }) === null);
});

it("leaves a shared account's new sign-in to who may change the place's connections", async () => {
	const { screen } = await card({ service: "Gmail", account: "gone" });
	await screen.findByRole("heading", { name: "Sign in to Gmail again" });
	await screen.findByText(/Somebody who may change the place's connections/);
	assert.ok(screen.queryByRole("button", { name: "Sign in again" }) === null);
});

it("holds nothing to press for others, and says how it ended", async () => {
	const { screen } = await card({ service: "Gmail" }, { canAnswer: false });
	await screen.findByText("Waiting for the person who asked for it.");
	assert.equal(screen.queryAllByRole("button").length, 0);
});

it("says in one line that it was connected", async () => {
	const { screen } = await card({ service: "Gmail" }, { canAnswer: false, status: "resolved" });
	await screen.findByText("Gmail is connected.");
});
