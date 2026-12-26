// The owner's list and an agent's card in a page of a real browser, on a real server with the real vault: a value shows
// only when asked for and goes again, nothing is deleted without a yes, and nobody but the owner is offered anything.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { PI_WORKSPACE, Request, type RequestId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { SecretsSheet } from "../key-list.tsx";
import { OwnKeys } from "../own.ts";
import { addKey, ask, kept, makeProject } from "./world.node.ts";

const VALUE = "demo_value_7Qm2Zx9Lk4Rt";
const OTHER = "demo_other_1Ab8Cd3Ef6Gh";
const EVERYWHERE = { kind: "everywhere" } as const;
const only = (...places: WorkspaceId[]) => ({ kind: "places", places }) as const;

const find = <E extends HTMLElement = HTMLElement>(selector: string) =>
	waitFor(() => {
		const found = document.querySelector<E>(selector);
		assert.ok(found !== null, selector);
		return found;
	});
const text = (selector: string) => document.querySelector(selector)?.textContent ?? null;
/** Everything the page holds: its text, its fields, its address and its storage. */
const holds = (value: string) =>
	[
		document.documentElement.outerHTML,
		...[...document.querySelectorAll<HTMLInputElement>("input, textarea")].map((field) => field.value),
		JSON.stringify({ ...localStorage, ...sessionStorage }),
		JSON.stringify(history.state),
		location.href,
	].some((each) => each.includes(value));

/** Pi's own id, which a page knows its workspaces by. */
async function rootOf(page: ComponentPage): Promise<WorkspaceId> {
	let root: WorkspaceId | undefined;
	function Root() {
		const hold = useWorkspace(PI_WORKSPACE, ["info"]);
		root = hold.kind === "ready" ? hold.held.data.info.workspace : undefined;
		return null;
	}
	page.render(<Root />);
	await waitFor(() => assert.ok(root !== undefined));
	return root!;
}

function Card({ request }: { readonly request: RequestId }) {
	return <RequestSheet state={useRequest(request)} />;
}

const openList = async (page: ComponentPage) => {
	page.render(<SecretsSheet onClose={() => {}} />);
	await page.loaded();
};

it("a new key: its form says what is wrong, saves, and opens the key; no value stays on the page", async () => {
	const page = await componentPage({ as: "owner" });
	const { project } = await makeProject(await rootOf(page), "Coffee shop");
	await openList(page);
	await page.user.click(await find("[data-secrets-none] [data-secrets-add]"));
	const name = await find<HTMLInputElement>("[data-secrets-name-field]");
	assert.ok(document.activeElement === name, "typing starts at once");
	const save = () => document.querySelector<HTMLButtonElement>("[data-secrets-save]")!;
	await page.user.type(name, "2-WRONG");
	await page.screen.findByText(/don't start with a digit/);
	await page.user.clear(name);
	await page.user.type(name, "PATH");
	await page.screen.findByText(/The system uses this name/);
	await page.user.clear(name);
	await page.user.type(name, "DEMO_KEY");
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await page.user.type(await find("[data-secrets-about-field]"), "Reads payments");
	await page.user.click(page.screen.getByRole("button", { name: "Only in…" }));
	await page.screen.findByText("Choose at least one.");
	assert.equal(save().getAttribute("aria-disabled") ?? String(save().disabled), "true");
	await page.user.click(await find("[data-secrets-place='Coffee shop']"));
	await page.user.click(save());
	await find("[data-secrets-page=DEMO_KEY]");
	assert.ok(!holds(VALUE));
	assert.deepEqual(await kept(), [
		{ name: "DEMO_KEY", about: "Reads payments", scope: only(project), elsewhere: false, value: VALUE },
	]);
});

it("a value shows when asked for, one key at a time, and is gone with its page", async () => {
	const page = await componentPage({ as: "owner" });
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	await openList(page);
	assert.ok(!holds(VALUE));
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.user.click(await find("[data-secrets-show]"));
	assert.equal((await find("[data-secrets-shown]")).textContent, VALUE);
	await page.user.click(await find("[data-secrets-show]"));
	await waitFor(() => assert.ok(!holds(VALUE), "hidden"));
	await page.user.click(await find("[data-secrets-show]"));
	await find("[data-secrets-shown]");
	await page.user.click(await find("[data-secrets-back]"));
	await waitFor(() => assert.ok(document.activeElement?.matches("[data-secrets-name=DEMO_KEY]"), "back at its row"));
	assert.ok(!holds(VALUE));
});

it("a value hides once its tab is out of sight", async () => {
	const page = await componentPage({ as: "owner" });
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	await openList(page);
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.user.click(await find("[data-secrets-show]"));
	await find("[data-secrets-shown]");
	Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
	document.dispatchEvent(new Event("visibilitychange"));
	delete (document as { visibilityState?: unknown }).visibilityState;
	await waitFor(() => assert.ok(!holds(VALUE)));
});

it("copies without showing", async () => {
	const page = await componentPage({ as: "owner" });
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	const written: string[] = [];
	const clipboard = {
		write: async ([item]: ClipboardItem[]) => void written.push(await (await item!.getType("text/plain")).text()),
	};
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
	await openList(page);
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.user.click(await find("[data-secrets-copy]"));
	await waitFor(() => assert.equal(text("[data-secrets-copy]"), "Copied"));
	assert.deepEqual(written, [VALUE]);
	assert.ok(!holds(VALUE));
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
	await page.user.click(await find("[data-secrets-copy]"));
	await page.screen.findByText(/doesn't allow copying/);
	assert.ok(!holds(VALUE));
	delete (navigator as { clipboard?: unknown }).clipboard;
});

it("a key's page changes one thing at a time, replaces a value, and deletes only after a yes", async () => {
	const page = await componentPage({ as: "owner" });
	const { project } = await makeProject(await rootOf(page), "Coffee shop");
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	await openList(page);
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.user.click(await find("[data-secrets-about]"));
	const about = await find<HTMLInputElement>("[data-secrets-about-field]");
	await page.user.clear(about);
	await page.user.type(about, "Refunds");
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(text("[data-secrets-about]"), "Refunds"));
	await page.user.click(page.screen.getByRole("button", { name: "Only in…" }));
	await page.user.click(await find("[data-secrets-place='Coffee shop']"));
	await waitFor(async () => assert.deepEqual((await kept())[0]!.scope, only(project)));
	await page.loaded();
	await page.user.click(page.screen.getByText("Also on other machines"));
	const row = { name: "DEMO_KEY", about: "Refunds", scope: only(project), elsewhere: true };
	await waitFor(async () => assert.deepEqual(await kept(), [{ ...row, value: VALUE }]));
	await page.user.click(await find("[data-secrets-place='Coffee shop']"));
	await page.screen.findByText("Choose at least one.");
	await page.user.click(await find("[data-secrets-replace]"));
	await page.user.type(await find("[data-secrets-value]"), OTHER);
	await page.user.keyboard("{Enter}");
	await find("[data-secrets-show]");
	assert.deepEqual(await kept(), [{ ...row, value: OTHER }]);
	assert.ok(!holds(OTHER));
	await page.user.click(await find("[data-secrets-remove]"));
	await page.screen.findByText("Delete DEMO_KEY?");
	assert.equal((await kept()).length, 1, "asked first");
	await page.user.click(page.screen.getByRole("button", { name: "Delete" }));
	await find("[data-secrets-none]");
	assert.deepEqual(await kept(), []);
});

it("nobody but the owner gets the list or a card's field", async () => {
	const page = await componentPage({ as: "admin" });
	page.render(<SecretsSheet onClose={() => {}} />);
	await page.screen.findByText("Only the owner of this Pi can answer this.");
	assert.equal(document.querySelectorAll("[data-secrets-list], [data-secrets-add]").length, 0);
});

it("a card saves for the session's project alone, tells the agent, and keeps no value", async () => {
	const page = await componentPage({ as: "owner" });
	const { project, session } = await makeProject(await rootOf(page), "Coffee shop");
	const request = await ask(session, "DEMO_KEY", { url: "https://dashboard.example.com/keys?a=1" });
	page.render(<Card request={request} />);
	const link = await find<HTMLAnchorElement>("[data-secrets-get]");
	assert.equal(link.textContent, "Get it at dashboard.example.com");
	assert.equal(link.rel, "noreferrer noopener");
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-done]");
	assert.deepEqual(await kept(), [
		{ name: "DEMO_KEY", about: "Reads the payments", scope: only(project), elsewhere: false, value: VALUE },
	]);
	assert.ok(!holds(VALUE));
});

it("a card whose save fails keeps what was typed, and saves at the next press", async () => {
	const page = await componentPage({ as: "owner", expectErrors: "the save is refused once" });
	const { session } = await makeProject(await rootOf(page), "Coffee shop");
	page.render(<Card request={await ask(session, "DEMO_KEY")} />);
	const adding = page.calls.hold(OwnKeys, "add");
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await page.user.click(await find("[data-secrets-save]"));
	await adding.made;
	adding.refuse(new Error("the disk is full"));
	await page.screen.findByText(/disk is full/);
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-value]")).value, VALUE, "typed once is enough");
	assert.deepEqual(await kept(), []);
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-done]");
	assert.equal((await kept()).length, 1);
});

it("a card that saved but couldn't tell the agent only tells it again", async () => {
	const page = await componentPage({ as: "owner", expectErrors: "the answer is refused once" });
	const { session } = await makeProject(await rootOf(page), "Coffee shop");
	page.render(<Card request={await ask(session, "DEMO_KEY")} />);
	const answering = page.calls.hold(Request, "answer");
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await page.user.click(await find("[data-secrets-save]"));
	await answering.made;
	answering.refuse(new Error("the link is down"));
	await find("[data-secrets-saved]");
	assert.ok(!holds(VALUE));
	assert.equal((await kept()).length, 1);
	await waitFor(() => assert.ok(document.querySelector("[data-secrets-request]")?.hasAttribute("inert") === false));
	await page.user.click(await find("[data-secrets-tell]"));
	await find("[data-secrets-done]");
	assert.equal((await kept()).length, 1);
});

it("a card offers a key kept to another project, without its value being typed again", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
	await addKey("DEMO_KEY", VALUE, only(shop.project));
	page.render(<Card request={await ask(blog.session, "DEMO_KEY")} />);
	await find("[data-secrets-other]");
	assert.equal(document.querySelectorAll("[data-secrets-value]").length, 0);
	await page.user.click(await find("[data-secrets-use]"));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await kept()).map(({ scope, value }) => [scope, value]),
		[[only(shop.project, blog.project), VALUE]],
	);
});

it("a card for a new value replaces the one in use, and one for another machine allows it there", async () => {
	const page = await componentPage({ as: "owner" });
	const { session } = await makeProject(await rootOf(page), "Coffee shop");
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	page.render(<Card request={await ask(session, "DEMO_KEY", { replaces: true })} />);
	await page.screen.findByText("It takes the place of the present value.");
	assert.equal(document.querySelectorAll("[data-secrets-scope]").length, 0, "where it is used stays");
	await page.user.type(await find("[data-secrets-value]"), OTHER);
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await kept()).map(({ scope, value, elsewhere }) => [scope, value, elsewhere]),
		[[EVERYWHERE, OTHER, false]],
	);
	page.render(null);
	const machine = "another-machine" as MachineId;
	page.render(<Card request={await ask(session, "DEMO_KEY", { machine })} />);
	await page.user.click(await find("[data-secrets-allow]"));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await kept()).map(({ value, elsewhere }) => [value, elsewhere]),
		[[OTHER, true]],
	);
});

it("a link that isn't plainly a web page is no link", async () => {
	const page = await componentPage({ as: "owner" });
	const { session } = await makeProject(await rootOf(page), "Coffee shop");
	for (const url of ["http://example.com", "javascript:alert(1)", "https://example.com@evil.example/keys", "keys"]) {
		page.render(<Card key={url} request={await ask(session, "DEMO_KEY", { url })} />);
		await find("[data-secrets-value]");
		assert.equal(document.querySelectorAll("[data-secrets-get]").length, 0, url);
		page.render(null);
	}
});
