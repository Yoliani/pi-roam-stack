// The owner's list and an agent's card in a page of a real browser, on a real server with the real vault: a value shows
// only when asked for and goes again, nothing is deleted without a yes, and nobody but the owner is offered anything.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { PI_WORKSPACE, Request, type RequestId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, Machines } from "@earendil-works/pi-roam/v1/environments";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRegistry, useRequest, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { SecretsSheet } from "../key-list.tsx";
import { OwnItems, OwnKeys } from "../own.ts";
import {
	addItem,
	addKey,
	allowLoginMachine,
	ask,
	editItem,
	extendKey,
	forgedAsk,
	kept,
	keptItems,
	makeProject,
	makeSession,
	mayRead,
	moveSession,
	pluginAsks,
	removeItem,
	removeKey,
	rename,
	rescope,
	shareLogin,
	unshareLogin,
} from "./world.node.ts";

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
	await page.user.click(await find("[data-secrets-add-kind=key]"));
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
		{ name: "DEMO_KEY", about: "Reads payments", scope: only(project), machines: [], value: VALUE },
	]);
});

it("a value shows when asked for, one key at a time, and is gone with its page", async () => {
	const page = await componentPage({ as: "owner" });
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	await openList(page);
	assert.ok(!holds(VALUE));
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.loaded();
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
	await page.loaded();
	await page.user.click(await find("[data-secrets-show]"));
	await find("[data-secrets-shown]");
	Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
	document.dispatchEvent(new Event("visibilitychange"));
	delete (document as { visibilityState?: unknown }).visibilityState;
	await waitFor(() => assert.ok(!holds(VALUE)));
});

it("a value with characters no one sees is named before it is saved, and one press removes them", async () => {
	const page = await componentPage({ as: "owner" });
	await openList(page);
	await page.user.click(await find("[data-secrets-add]"));
	await page.user.click(await find("[data-secrets-add-kind=key]"));
	await page.user.type(await find("[data-secrets-name-field]"), "DEMO_KEY");
	await page.screen.findByText("At least 8 characters");
	const field = await find<HTMLTextAreaElement>("[data-secrets-value]");
	await page.user.type(field, "short");
	await page.screen.findByText(/fewer than 8 characters/);
	await page.user.clear(field);
	await page.user.type(field, "cafe\u0301123");
	await page.screen.findByText(/fewer than 8 characters/);
	await page.user.clear(field);
	await page.user.type(field, `demo\u200b${VALUE}`);
	await page.screen.findByText(/characters no one can see/);
	const save = document.querySelector<HTMLButtonElement>("[data-secrets-save]")!;
	assert.equal(save.getAttribute("aria-disabled") ?? String(save.disabled), "true");
	await page.user.click(await find("[data-secrets-unseen]"));
	await page.user.click(save);
	await find("[data-secrets-page=DEMO_KEY]");
	assert.equal((await kept())[0]!.value, `demo${VALUE}`);
});

it("a value that arrives after its tab went out of sight isn't shown", async () => {
	const page = await componentPage({ as: "owner" });
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	await openList(page);
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.loaded();
	const reading = page.calls.holdAnswer(OwnKeys, "read");
	await page.user.click(await find("[data-secrets-show]"));
	await reading.answered;
	Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
	document.dispatchEvent(new Event("visibilitychange"));
	reading.release();
	await page.loaded();
	assert.ok(!holds(VALUE));
	delete (document as { visibilityState?: unknown }).visibilityState;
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
	await page.loaded();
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
	await page.loaded();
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
	const row = { name: "DEMO_KEY", about: "Refunds", scope: only(project), machines: [] };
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
		{ name: "DEMO_KEY", about: "Reads the payments", scope: only(project), machines: [], value: VALUE },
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
	await page.screen.findByText("You have a DEMO_KEY for Coffee shop.");
	assert.equal(document.querySelectorAll("[data-secrets-value]").length, 0);
	await page.user.click(page.screen.getByRole("button", { name: "Also allow in Travel blog" }));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await kept()).map(({ scope, value }) => [scope, value]),
		[[only(shop.project, blog.project), VALUE]],
	);
});

it("a card says that a key would go from one project to everywhere, and names the project whole", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const [north, south] = [await makeProject(root, "North"), await makeProject(root, "South")];
	const shop = await makeProject(north.project, "Shop");
	await makeProject(south.project, "Shop");
	await addKey("DEMO_KEY", VALUE, only(shop.project));
	page.render(<Card request={await ask(await makeSession(root), "DEMO_KEY")} />);
	await page.screen.findByText(/for North › Shop/);
	await page.screen.findByText(/in no project/);
	await page.user.click(page.screen.getByRole("button", { name: "Allow everywhere" }));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await kept()).map(({ scope }) => scope),
		[EVERYWHERE],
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
		(await kept()).map(({ scope, value, machines }) => [scope, value, machines]),
		[[EVERYWHERE, OTHER, []]],
	);
	page.render(null);
	const machine = "another-machine" as MachineId;
	page.render(<Card request={await ask(session, "DEMO_KEY", { machine })} />);
	await page.screen.findByText(/not allowed on another machine/);
	await page.user.click(await find("[data-secrets-allow]"));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await kept()).map(({ value, machines }) => [value, machines]),
		[[OTHER, [machine]]],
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

const PASSWORD = "demo_password_7Qm2Zx9Lk4Rt";
const NOTE = "velvet-harbor-8841 opens the storage room";
const LOGIN = { website: "admin.shop.example", username: "owner@shop.example", password: PASSWORD, note: NOTE };
/** For what comes at once or not at all. */
const SOON = { timeout: 5000 };
/** What every item without agents has. */
const PRIVATE = { agents: null };
const outOfSight = () => {
	Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
	document.dispatchEvent(new Event("visibilitychange"));
	delete (document as { visibilityState?: unknown }).visibilityState;
};
const pressable = (button: HTMLButtonElement) =>
	(button.getAttribute("aria-disabled") ?? String(button.disabled)) !== "true";

it("a new login: with a generated password, which no browser is invited to keep, and nothing of it stays", async () => {
	const page = await componentPage({ as: "owner" });
	await openList(page);
	await page.user.click(await find("[data-secrets-add]"));
	await page.user.click(await find("[data-secrets-add-kind=login]"));
	await page.user.type(await find("[data-secrets-title-field]"), "Shop admin");
	await page.user.type(await find("[data-secrets-website-field]"), LOGIN.website);
	await page.user.type(await find("[data-secrets-username-field]"), LOGIN.username);
	const field = await find<HTMLTextAreaElement>("[data-secrets-password]");
	await page.user.type(field, "4711");
	await page.screen.findByText(/You can keep it, but agents couldn't use this login/);
	assert.ok(pressable(await find<HTMLButtonElement>("[data-secrets-save]")), "a short one can be kept");
	await page.user.click(await find("[data-secrets-generate]"));
	assert.match(field.value, /^[A-Za-z0-9!#%*+.:=?@_-]{20}$/);
	const first = field.value;
	await page.user.click(await page.screen.findByRole("button", { name: "Without" }));
	assert.match(field.value, /^[A-Za-z0-9]{20}$/);
	await page.user.click(await page.screen.findByRole("button", { name: "Another one" }));
	assert.notEqual(field.value, first);
	assert.equal(document.querySelectorAll("input[type=password], form [name], form [autocomplete=on]").length, 0);
	for (const each of document.querySelectorAll("form input:not([type=range]), form textarea"))
		assert.equal(each.getAttribute("autocomplete"), "off");
	const made = field.value;
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-page='Shop admin']");
	assert.ok(!holds(made));
	assert.deepEqual(await keptItems(), [
		{ kind: "login", title: "Shop admin", ...PRIVATE, parts: { ...LOGIN, password: made, note: "" } },
	]);
});

it("a login's page: website and user name at once, password and note when asked for, each copied by itself", async () => {
	const page = await componentPage({ as: "owner" });
	await addItem("login", "Shop admin", LOGIN);
	const written: string[] = [];
	const clipboard = {
		write: async ([item]: ClipboardItem[]) => void written.push(await (await item!.getType("text/plain")).text()),
	};
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
	await openList(page);
	for (const value of Object.values(LOGIN)) assert.ok(!holds(value), "nothing in the list");
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	const website = await find("[data-secrets-shown=website] a");
	assert.equal(website.getAttribute("href"), "https://admin.shop.example/");
	assert.equal(website.getAttribute("rel"), "noreferrer noopener");
	assert.equal((await find("[data-secrets-shown=username]")).textContent, LOGIN.username);
	assert.ok(!holds(PASSWORD) && !holds(NOTE));
	for (const part of ["username", "password"]) {
		await page.user.click(await find(`[data-secrets-copy=${part}]`));
		await waitFor(() => assert.equal(text(`[data-secrets-copy=${part}]`), "Copied"));
	}
	assert.deepEqual(written, [LOGIN.username, PASSWORD]);
	assert.ok(!holds(PASSWORD));
	await page.user.click(await find("[data-secrets-show=password]"));
	assert.equal((await find("[data-secrets-shown=password]")).textContent, PASSWORD);
	outOfSight();
	await waitFor(() => assert.equal(document.querySelectorAll("[data-secrets-shown]").length, 0));
	for (const value of Object.values(LOGIN)) assert.ok(!holds(value));
	delete (navigator as { clipboard?: unknown }).clipboard;
});

it("an address that would run something is no link", async () => {
	const page = await componentPage({ as: "owner" });
	await addItem("login", "Shop admin", { ...LOGIN, website: "javascript:alert(1)" });
	await openList(page);
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	assert.equal((await find("[data-secrets-shown=website]")).textContent, "javascript:alert(1)");
	assert.equal(document.querySelectorAll("[data-secrets-shown] a").length, 0);
});

it("changing a login doesn't load its password, keeps it when left empty, and is covered out of sight", async () => {
	const page = await componentPage({ as: "owner" });
	await addItem("login", "Shop admin", LOGIN);
	await openList(page);
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	await page.user.click(await find("[data-secrets-change]"));
	const user = await find<HTMLInputElement>("[data-secrets-username-field]");
	assert.equal(user.value, LOGIN.username);
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-password]")).value, "");
	await page.screen.findByText("Leave it empty to keep the present one.");
	assert.ok(!holds(PASSWORD));
	await page.user.clear(user);
	await page.user.type(user, "helper@shop.example");
	outOfSight();
	await find("[data-secrets-covered]");
	for (const value of [...Object.values(LOGIN), "helper@shop.example"]) assert.ok(!holds(value), "covered");
	await page.user.click(await page.screen.findByRole("button", { name: "Go on" }));
	assert.equal((await find<HTMLInputElement>("[data-secrets-username-field]")).value, "helper@shop.example");
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-shown=username]");
	const parts = { ...LOGIN, username: "helper@shop.example" };
	assert.deepEqual(
		(await keptItems()).map((each) => each.parts),
		[parts],
	);
});

it("a login is allowed for agents only by its owner's choice of a name and a place, and made private again", async () => {
	const page = await componentPage({ as: "owner" });
	const { project } = await makeProject(await rootOf(page), "Coffee shop");
	await addItem("login", "Café admin", LOGIN);
	await openList(page);
	assert.match(text("[data-secrets-name='Café admin']")!, /Private/);
	await page.user.click(await find("[data-secrets-name='Café admin']"));
	await page.user.click(await find("[data-secrets-let]"));
	assert.equal((await find<HTMLInputElement>("[data-secrets-name-field]")).value, "CAFE_ADMIN");
	await page.screen.findByText("Commands get CAFE_ADMIN_USERNAME, CAFE_ADMIN_PASSWORD, CAFE_ADMIN_URL");
	assert.ok(!pressable(await find<HTMLButtonElement>("[data-secrets-save]")), "no place is chosen for them");
	await page.user.click(page.screen.getByRole("button", { name: "Only in…" }));
	await page.user.click(await find("[data-secrets-place='Coffee shop']"));
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-shared=CAFE_ADMIN]");
	const agents = async () => (await keptItems())[0]!.agents;
	assert.deepEqual(await agents(), { name: "CAFE_ADMIN", scope: only(project), machines: [] });
	await page.user.click(page.screen.getByRole("button", { name: "Everywhere" }));
	await waitFor(async () => assert.deepEqual((await agents())?.scope, EVERYWHERE));
	await page.loaded();
	await page.user.click(await find("[data-secrets-change]"));
	await page.user.type(await find("[data-secrets-password]"), "4711");
	await page.screen.findByText(/Agents can't have this password/);
	assert.ok(!pressable(await find<HTMLButtonElement>("[data-secrets-save]")));
	await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
	await page.user.click(await find("[data-secrets-unshare]"));
	await find("[data-secrets-private]");
	assert.equal(await agents(), null);
});

it("after 30 seconds what shows is hidden, and a form nobody types in is covered", async () => {
	const page = await componentPage({ as: "owner" });
	await addItem("login", "Shop admin", LOGIN);
	// The page's 30 seconds pass in one here; every other time stays as it is.
	const real = window.setTimeout;
	const asked: number[] = [];
	window.setTimeout = ((act: () => void, ms = 0) => {
		if (ms === 30_000) asked.push(ms);
		return real(act, ms === 30_000 ? 1000 : ms);
	}) as typeof window.setTimeout;
	try {
		await openList(page);
		await page.user.click(await find("[data-secrets-name='Shop admin']"));
		await find("[data-secrets-shown=username]");
		await waitFor(() => assert.equal(document.querySelectorAll("[data-secrets-shown]").length, 0), { timeout: 5000 });
		await page.user.click(await find("[data-secrets-show=password]"));
		await find("[data-secrets-shown=password]");
		await waitFor(() => assert.ok(!holds(PASSWORD)), { timeout: 5000 });
		await page.user.click(await find("[data-secrets-change]"));
		await find("[data-secrets-covered]");
		for (const value of Object.values(LOGIN)) assert.ok(!holds(value));
		assert.ok(asked.length >= 4);
	} finally {
		window.setTimeout = real;
	}
});

it("a form from before a login was allowed, or allowed elsewhere, gives agents no new password", async () => {
	const page = await componentPage({ as: "owner" });
	const key = await addItem("login", "Shop admin", LOGIN);
	const { project } = await makeProject(await rootOf(page), "Coffee shop");
	await openList(page);
	const edit = async (password: string, meanwhile: () => Promise<unknown>) => {
		await page.user.click(await find("[data-secrets-name='Shop admin']"));
		await page.user.click(await find("[data-secrets-change]"));
		await page.user.type(await find("[data-secrets-password]"), password);
		await meanwhile();
		await page.loaded();
		await page.user.click(await find("[data-secrets-save]"));
		await page.screen.findByText(/changed somewhere else meanwhile/, undefined, SOON);
		assert.equal((await keptItems())[0]!.parts.password, PASSWORD);
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		await find("[data-secrets-shown=username]");
		await page.loaded();
		await page.user.click(await find("[data-secrets-back]"));
	};
	await edit("only-for-me-1", () => shareLogin(key, "SHOP_ADMIN", only(project)));
	await edit("only-for-the-shop-1", () => shareLogin(key, "SHOP_ADMIN", EVERYWHERE));
	await edit("only-by-that-name-1", async () => {
		await unshareLogin(key);
		await shareLogin(key, "OTHER_ADMIN", EVERYWHERE);
	});
});

it("what is typed in a field goes back to dots when its tab goes out of sight, and after 30 seconds", async () => {
	const page = await componentPage({ as: "owner" });
	const { session } = await makeProject(await rootOf(page), "Coffee shop");
	const shown = () => document.querySelectorAll("[data-secrets-value-show][aria-pressed=true]").length;
	const real = window.setTimeout;
	const check = async () => {
		await find("[data-secrets-value]");
		await page.loaded();
		await page.user.type(await find("[data-secrets-value]"), VALUE);
		await page.user.click(await find("[data-secrets-value-show]"));
		assert.equal(shown(), 1);
		outOfSight();
		await waitFor(() => assert.equal(shown(), 0), SOON);
		assert.equal((await find<HTMLTextAreaElement>("[data-secrets-value]")).value, VALUE, "typed once is enough");
		window.setTimeout = ((act: () => void, ms = 0) => real(act, ms === 30_000 ? 500 : ms)) as typeof setTimeout;
		await page.user.click(await find("[data-secrets-value-show]"));
		await waitFor(() => assert.equal(shown(), 0), { timeout: 4000 });
		window.setTimeout = real;
	};
	try {
		await openList(page);
		await page.user.click(await find("[data-secrets-add]"));
		await page.user.click(await find("[data-secrets-add-kind=key]"));
		await check();
		page.render(null);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-secrets-value]").length, 0));
		page.render(<Card request={await ask(session, "DEMO_KEY")} />);
		await check();
	} finally {
		window.setTimeout = real;
	}
});

it("a form that opens while its tab is out of sight is covered when one comes back", async () => {
	const page = await componentPage({ as: "owner" });
	await addItem("login", "Shop admin", LOGIN);
	await openList(page);
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	await find("[data-secrets-change]");
	const release = await holdForm(page);
	Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
	try {
		release();
		await waitFor(() => assert.ok(document.querySelector("[data-secrets-covered]") !== null), SOON);
		assert.ok(!holds(NOTE));
	} finally {
		delete (document as { visibilityState?: unknown }).visibilityState;
	}
});

it("“Only in…” says that everywhere still counts until a project is chosen, for a login and a key", async () => {
	const page = await componentPage({ as: "owner" });
	await makeProject(await rootOf(page), "Coffee shop");
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	await shareLogin(await addItem("login", "Shop admin", LOGIN), "SHOP_ADMIN", EVERYWHERE);
	await openList(page);
	for (const name of ["Shop admin", "DEMO_KEY"]) {
		await page.user.click(await find(`[data-secrets-name='${name}']`));
		await find("[data-secrets-where]");
		await page.loaded();
		assert.equal(page.screen.queryAllByText(/still allowed everywhere/).length, 0);
		await page.user.click(page.screen.getByRole("button", { name: "Only in…" }));
		await page.screen.findByText(/still allowed everywhere/, undefined, SOON);
		await page.loaded();
		await page.user.click(await find("[data-secrets-place='Coffee shop']"));
		await waitFor(() => assert.equal(page.screen.queryAllByText(/still allowed everywhere/).length, 0));
		await page.loaded();
		await page.user.click(await find("[data-secrets-back]"));
	}
});

/** Presses Change and holds the form's text back; React asks for it twice in a page under test. */
async function holdForm(page: ComponentPage): Promise<() => void> {
	const replies = [page.calls.holdAnswer(OwnItems, "form"), page.calls.holdAnswer(OwnItems, "form")];
	await page.user.click(await find("[data-secrets-change]"));
	for (const reply of replies) await reply.answered;
	assert.equal(document.querySelectorAll("[data-secrets-note-field]").length, 0);
	return () => {
		for (const reply of replies) reply.release();
	};
}

/** Opens the form of `title` with its text on the way, does `meanwhile` elsewhere, and lets the text come. */
async function slowForm(page: ComponentPage, title: string, meanwhile: () => Promise<unknown>) {
	await openList(page);
	await page.user.click(await find(`[data-secrets-name='${title}']`));
	await find("[data-secrets-change]");
	const release = await holdForm(page);
	await meanwhile();
	// The list knows of it already.
	await new Promise((later) => setTimeout(later, 500));
	release();
	await find("[data-secrets-note-field]");
}

it("a form whose text came late overwrites nothing newer, keeps what was typed, and shows the newer text", async () => {
	const page = await componentPage({ as: "owner" });
	const note = { website: "", username: "", password: "", note: "old text" };
	const key = await addItem("note", "Memo", note);
	await slowForm(page, "Memo", () => editItem(key, { note: "newer text", title: "Memo two" }));
	const field = await find<HTMLTextAreaElement>("[data-secrets-note-field]");
	assert.equal(field.value, "old text", "the case at hand");
	await page.user.type(field, " and mine");
	await page.user.click(await find("[data-secrets-save]"));
	const box = await waitFor(() => {
		const found = document.querySelector("[data-secrets-changed]");
		assert.ok(found !== null);
		return found;
	}, SOON);
	assert.match(box.textContent, /what you typed is still here.*Memo two.*newer text/s);
	assert.equal((await keptItems())[0]!.parts.note, "newer text");
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-note-field]")).value, "old text and mine");
	assert.ok(!pressable(await find<HTMLButtonElement>("[data-secrets-save]")), "looked at first");
	// Changed once more before they go on: refused again, not saved over it.
	await editItem(key, { note: "newest text" });
	await page.user.click(await find("[data-secrets-keep]"));
	await page.user.click(await find("[data-secrets-save]"));
	await waitFor(() => assert.match(text("[data-secrets-changed]") ?? "", /newest text/), SOON);
	await page.user.click(await find("[data-secrets-keep]"));
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-show=note]");
	assert.deepEqual(
		(await keptItems()).map(({ title, parts }) => [title, parts.note]),
		[["Memo", "old text and mine"]],
	);
});

it("a form whose login was allowed for agents while its text came gives them no private password", async () => {
	const page = await componentPage({ as: "owner" });
	const key = await addItem("login", "Shop admin", LOGIN);
	await slowForm(page, "Shop admin", () => shareLogin(key, "SHOP_ADMIN", EVERYWHERE));
	assert.equal(document.querySelectorAll("[data-secrets-form-agents]").length, 0, "it shows a private one");
	await page.user.type(await find("[data-secrets-password]"), "only-for-me-22");
	await page.user.click(await find("[data-secrets-save]"));
	await waitFor(() => assert.match(text("[data-secrets-changed]") ?? "", /as SHOP_ADMIN.*everywhere/s), SOON);
	assert.equal((await keptItems())[0]!.parts.password, PASSWORD);
	await page.user.click(await find("[data-secrets-take]"));
	assert.match((await find("[data-secrets-form-agents]")).textContent, /They get a new password too/);
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-password]")).value, "", "the newer one, without mine");
});

it("deleted elsewhere while somebody types: the text stays, and is saved as a new one", async () => {
	const page = await componentPage({ as: "owner" });
	const key = await addItem("login", "Shop admin", LOGIN);
	await shareLogin(key, "SHOP_ADMIN", EVERYWHERE);
	await openList(page);
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	await page.user.click(await find("[data-secrets-change]"));
	await page.user.type(await find("[data-secrets-note-field]"), " and mine");
	await removeItem(key);
	await waitFor(() => assert.ok(document.querySelector("[data-secrets-gone]") !== null), SOON);
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-note-field]")).value, `${NOTE} and mine`);
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-private]");
	assert.deepEqual(await keptItems(), [
		{ kind: "login", title: "Shop admin", ...PRIVATE, parts: { ...LOGIN, password: "", note: `${NOTE} and mine` } },
	]);

	// A page nobody types in goes, and a key's form stays though it can't be saved.
	const other = await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	await page.user.click(await find("[data-secrets-back]"));
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.user.click(await find("[data-secrets-replace]"));
	await page.user.type(await find("[data-secrets-value]"), OTHER);
	await removeKey(other);
	await waitFor(() => assert.ok(document.querySelector("[data-secrets-gone]") !== null), SOON);
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-value]")).value, OTHER);
	assert.ok(!pressable(await find<HTMLButtonElement>("[data-secrets-save]")));
	await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
	await find("[data-secrets-list]");
});

it("a new value says who gets it, and goes to nobody who came while it was typed", async () => {
	const page = await componentPage({ as: "owner" });
	const { project } = await makeProject(await rootOf(page), "Coffee shop");
	const key = await addKey("DEMO_KEY", VALUE, only(project));
	await openList(page);
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.user.click(await find("[data-secrets-replace]"));
	await waitFor(() => assert.match(text("[data-secrets-used]") ?? "", /in: Coffee shop\.$/), SOON);
	await page.user.type(await find("[data-secrets-value]"), OTHER);
	await extendKey(key, { place: null, plugin: PLUGIN });
	await page.user.click(await find("[data-secrets-save]"));
	await waitFor(() => assert.match(text("[data-secrets-changed]") ?? "", /everywhere.*acme\.forecast/s), SOON);
	assert.equal((await kept())[0]!.value, VALUE);
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-value]")).value, OTHER);
	await page.user.click(await find("[data-secrets-keep]"));
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-show]");
	assert.equal((await kept())[0]!.value, OTHER);
});

it("a login changed elsewhere while its name for agents is typed isn't allowed before one looked again", async () => {
	const page = await componentPage({ as: "owner" });
	const key = await addItem("login", "Shop admin", LOGIN);
	await openList(page);
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	await page.user.click(await find("[data-secrets-let]"));
	const name = await find<HTMLInputElement>("[data-secrets-name-field]");
	await page.user.clear(name);
	await page.user.type(name, "MY_NAME");
	await page.user.click(page.screen.getByRole("button", { name: "Everywhere" }));
	await editItem(key, { username: "another@shop.example" });
	await waitFor(() => assert.equal(text("[data-secrets-shown=username]"), "another@shop.example"), SOON);
	await page.user.click(await find("[data-secrets-save]"));
	await waitFor(() => assert.ok(document.querySelector("[data-secrets-changed]") !== null), SOON);
	assert.equal((await keptItems())[0]!.agents, null);
	assert.equal((await find<HTMLInputElement>("[data-secrets-name-field]")).value, "MY_NAME");
	await page.user.click(await find("[data-secrets-keep]"));
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-shared=MY_NAME]");
});

it("projects unticked one right after the other are both taken back, and other pages' choices show at once", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const made: WorkspaceId[] = [];
	for (const name of ["Alpha", "Beta", "Gamma"]) made.push((await makeProject(root, name)).project);
	const [alpha, , gamma] = made as [WorkspaceId, WorkspaceId, WorkspaceId];
	const key = await addKey("DEMO_KEY", VALUE, only(...made));
	await shareLogin(await addItem("login", "Shop admin", LOGIN), "SHOP_ADMIN", only(...made));
	await openList(page);
	const scopes = async () => [(await kept())[0]!.scope, (await keptItems())[0]!.agents!.scope];
	for (const [at, name] of ["DEMO_KEY", "Shop admin"].entries()) {
		await page.user.click(await find(`[data-secrets-name='${name}']`));
		await find("[data-secrets-place=Alpha]");
		await page.loaded();
		const sending = at === 0 ? page.calls.hold(OwnKeys, "change") : page.calls.hold(OwnItems, "share");
		await page.user.click(await find("[data-secrets-place=Alpha]"));
		await sending.made;
		// The second counts too, while the first is still on its way; to tick one waits.
		await page.user.click(await find("[data-secrets-place=Beta]"));
		assert.ok(!usable(placeBox("Alpha")) && usable(placeBox("Gamma")));
		sending.release();
		await waitFor(async () => assert.deepEqual((await scopes())[at], only(gamma)), SOON);
		await page.loaded();
		await page.user.click(await find("[data-secrets-back]"));
	}

	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await find("[data-secrets-place=Gamma]");
	const pressed = (name: string) => page.screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true";
	assert.ok(pressed("Only in…"));
	await rescope(key, EVERYWHERE);
	await waitFor(() => assert.ok(pressed("Everywhere") && !pressed("Only in…")), SOON);
	await page.user.click(page.screen.getByRole("button", { name: "Only in…" }));
	await page.screen.findByText(/still allowed everywhere/, undefined, SOON);
	await rescope(key, only(alpha));
	await waitFor(() => assert.equal(page.screen.queryAllByText(/still allowed everywhere/).length, 0), SOON);
	await rescope(key, EVERYWHERE);
	await waitFor(() => assert.ok(pressed("Everywhere")), SOON);
});

/** Whether a control can be pressed: a button, or a row's switch or checkbox. */
const usable = (control: Element | null) => {
	assert.ok(control !== null);
	return !control.matches("[disabled], [aria-disabled=true], [data-disabled]");
};
const everywhere = (page: ComponentPage) => page.screen.getByRole("button", { name: "Everywhere" });
const placeBox = (name: string) => document.querySelector(`[data-secrets-place='${name}']`);
const machineSwitch = () => document.querySelector<HTMLElement>("[data-secrets-machine-allowed]");
const BOX = "machine-made-up-1" as MachineId;
const SPARE = "machine-made-up-2" as MachineId;

for (const when of ["just opened", "allowed in another tab"] as const)
	it(`while a key's plugins aren't on its page nothing widens it, and all can be taken back: ${when}`, async () => {
		const page = await componentPage({ as: "owner" });
		const root = await rootOf(page);
		const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
		const key = await addKey("DEMO_KEY", VALUE, only(shop.project, blog.project));
		await makeProject(root, "Zoo");
		await extendKey(key, { machine: BOX });
		if (when === "just opened") await extendKey(key, { plugin: PLUGIN });
		await openList(page);
		const opens = when === "just opened";
		if (!opens) {
			await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
			await page.screen.findByText("No plugin has asked for it.");
			await waitFor(() => assert.ok(usable(everywhere(page))));
		}
		// A page under test asks twice as it opens.
		const late = Array.from({ length: opens ? 2 : 1 }, () => page.calls.holdAnswer(OwnKeys, "plugins"));
		if (opens) await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
		else await extendKey(key, { plugin: PLUGIN });
		for (const each of late) await each.answered;
		await waitFor(() => assert.ok(placeBox("Zoo") !== null && machineSwitch() !== null));
		await waitFor(() => assert.ok(!usable(everywhere(page))), SOON);
		assert.ok(!usable(placeBox("Zoo")));
		assert.ok(!holds(PLUGIN), "the case at hand: the page doesn't name it");
		assert.ok(usable(placeBox("Travel blog")) && usable(machineSwitch()), "taking back works all the same");
		// The list comes, and with it the count: then what one sees is what one widens.
		for (const each of late) each.release();
		await waitFor(() => assert.ok(holds(PLUGIN) && usable(everywhere(page))), SOON);
		await page.loaded();
		await page.user.click(everywhere(page));
		await waitFor(async () => assert.deepEqual((await kept())[0]!.scope, EVERYWHERE), SOON);
	});

it("a key whose plugins can't be read says so, is widened by nothing, and can be taken back and tried again", async () => {
	const page = await componentPage({ as: "owner", expectErrors: "the plugins are refused" });
	const root = await rootOf(page);
	const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
	const key = await addKey("DEMO_KEY", VALUE, only(shop.project, blog.project));
	await makeProject(root, "Zoo");
	await extendKey(key, { machine: BOX, plugin: PLUGIN });
	await openList(page);
	const refused = [0, 1].map(() => page.calls.hold(OwnKeys, "plugins"));
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	for (const each of refused) {
		await each.made;
		each.refuse(new Error("the line is cut"));
	}
	await page.screen.findByText(/plugins that may read it can't be shown/, undefined, SOON);
	await page.loaded();
	assert.ok(!usable(everywhere(page)) && !usable(placeBox("Zoo")));
	const again = [page.calls.hold(OwnKeys, "plugins"), page.calls.hold(OwnKeys, "plugins")] as const;
	await page.user.click(await find("[data-secrets-place='Travel blog']"));
	await again[0].made;
	again[0].refuse(new Error("the line is cut"));
	await waitFor(async () => assert.deepEqual((await kept())[0]!.scope, only(shop.project)), SOON);
	await page.loaded();
	await page.user.click(machineSwitch()!);
	await again[1].made;
	again[1].refuse(new Error("the line is cut"));
	await waitFor(async () => assert.deepEqual((await kept())[0]!.machines, []), SOON);
	await page.loaded();
	await page.user.click(await find("[data-secrets-plugins-again]"));
	await waitFor(() => assert.ok(holds(PLUGIN) && usable(everywhere(page))), SOON);
});

for (const what of ["key", "login"] as const)
	it(`a ${what}'s machines that can't be listed are named by their ids, each to be taken back`, async () => {
		const page = await componentPage({ as: "owner" });
		const { project } = await makeProject(await rootOf(page), "Coffee shop");
		if (what === "key") {
			const key = await addKey("DEMO", VALUE, only(project));
			for (const machine of [BOX, SPARE]) await extendKey(key, { machine });
		} else {
			const key = await addItem("login", "DEMO", LOGIN);
			await shareLogin(key, "SHOP_ADMIN", only(project));
			for (const machine of [BOX, SPARE]) await allowLoginMachine(key, machine);
		}
		const now = async () => (what === "key" ? (await kept())[0]! : (await keptItems())[0]!.agents!);
		page.calls.refuseHolds(Machines, "the list is lost");
		await openList(page);
		await page.user.click(await find("[data-secrets-name=DEMO]"));
		await page.screen.findByText(/machines can't be listed/, undefined, SOON);
		const switches = () => [...document.querySelectorAll("[data-secrets-machine-allowed]")];
		assert.equal(switches().length, 2);
		assert.ok(holds(`(${BOX})`) && holds(`(${SPARE})`));
		await page.loaded();
		await page.user.click(machineSwitch()!);
		await waitFor(async () => assert.deepEqual((await now()).machines, [SPARE]), SOON);
		await waitFor(() => assert.ok(switches().length === 1 && usable(everywhere(page))), SOON);
		await page.loaded();
		// What it touches is named, so it can be widened.
		await page.user.click(everywhere(page));
		await waitFor(async () => assert.deepEqual((await now()).scope, EVERYWHERE), SOON);
	});

it("a login whose text is on its way or can't be opened isn't widened, and can be made private", async () => {
	const page = await componentPage({ as: "owner", expectErrors: "its text is refused" });
	const root = await rootOf(page);
	const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
	await makeProject(root, "Zoo");
	const key = await addItem("login", "Shop admin", LOGIN);
	await shareLogin(key, "SHOP_ADMIN", only(shop.project, blog.project));
	await allowLoginMachine(key, BOX);
	await openList(page);
	const refused = [0, 1].map(() => page.calls.hold(OwnItems, "open"));
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	for (const each of refused) await each.made;
	// Not there after a moment: what takes back is, without it.
	await find("[data-secrets-unshare]");
	await waitFor(() => assert.ok(placeBox("Zoo") !== null && machineSwitch() !== null), SOON);
	assert.ok(!usable(everywhere(page)) && !usable(placeBox("Zoo")));
	for (const each of refused) each.refuse(new Error("the vault is shut"));
	await page.screen.findByText(/vault is shut/, undefined, SOON);
	await page.loaded();
	assert.ok(!usable(everywhere(page)) && usable(machineSwitch()));
	await page.user.click(await find("[data-secrets-place='Travel blog']"));
	await waitFor(async () => assert.deepEqual((await keptItems())[0]!.agents!.scope, only(shop.project)), SOON);
	await page.loaded();
	await page.user.click(await find("[data-secrets-unshare]"));
	await find("[data-secrets-private]");
	assert.equal((await keptItems())[0]!.agents, null);
	assert.equal(document.querySelectorAll("[data-secrets-let]").length, 0, "allowed anew only with its text there");
});

it("a login with a password too short to hide says why agents can't have it", async () => {
	const page = await componentPage({ as: "owner" });
	await addItem("login", "Alarm", { ...LOGIN, password: "4711" });
	await openList(page);
	await page.user.click(await find("[data-secrets-name=Alarm]"));
	assert.match((await find("[data-secrets-cannot]")).textContent, /fewer than 8 characters/);
	assert.equal(document.querySelectorAll("[data-secrets-let]").length, 0);
});

it("a note: written, shown when asked for, changed, and deleted only after a yes", async () => {
	const page = await componentPage({ as: "owner" });
	await openList(page);
	await page.user.click(await find("[data-secrets-add]"));
	await page.user.click(await find("[data-secrets-add-kind=note]"));
	await page.user.type(await find("[data-secrets-title-field]"), "Storage room");
	assert.ok(!pressable(await find<HTMLButtonElement>("[data-secrets-save]")), "empty");
	await page.user.type(await find("[data-secrets-note-field]"), NOTE);
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-page='Storage room']");
	await page.screen.findByText(/agents and plugins don't know this note/);
	assert.equal(document.querySelectorAll("[data-secrets-let], [data-secrets-where]").length, 0);
	assert.ok(!holds(NOTE));
	await page.user.click(await find("[data-secrets-show=note]"));
	assert.equal((await find("[data-secrets-shown=note]")).textContent, NOTE);
	await page.user.click(await find("[data-secrets-change]"));
	await page.user.type(await find("[data-secrets-note-field]"), "!");
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-show=note]");
	assert.equal((await keptItems())[0]!.parts.note, `${NOTE}!`);
	await page.user.click(await find("[data-secrets-remove]"));
	await page.screen.findByText("Delete Storage room?");
	assert.equal((await keptItems()).length, 1, "asked first");
	await page.user.click(page.screen.getByRole("button", { name: "Delete" }));
	await find("[data-secrets-none]");
	assert.deepEqual(await keptItems(), []);
});

it("one list: search and the kinds narrow it, and stay as one comes back from a page", async () => {
	const page = await componentPage({ as: "owner" });
	await addKey("SHOP_TOKEN", VALUE, EVERYWHERE);
	await addItem("login", "Shop admin", LOGIN);
	await addItem("note", "Storage room", { website: "", username: "", password: "", note: NOTE });
	await openList(page);
	const names = () =>
		[...document.querySelectorAll("[data-secrets-name]")].map((row) => row.getAttribute("data-secrets-name"));
	await find("[data-secrets-list]");
	assert.deepEqual(names(), ["Shop admin", "SHOP_TOKEN", "Storage room"]);
	await page.user.type(await find("[data-secrets-find]"), "shop");
	await waitFor(() => assert.deepEqual(names(), ["Shop admin", "SHOP_TOKEN"]));
	await page.user.click(page.screen.getByRole("button", { name: "Logins" }));
	await waitFor(() => assert.deepEqual(names(), ["Shop admin"]));
	await page.user.click(await find("[data-secrets-name='Shop admin']"));
	await find("[data-secrets-shown=username]");
	await page.user.click(await find("[data-secrets-back]"));
	await waitFor(() => assert.deepEqual(names(), ["Shop admin"]));
	await page.user.type(await find("[data-secrets-find]"), "zzz");
	await page.screen.findByText(/Search doesn't look into websites/);
	await page.user.click(await find("[data-secrets-add]"));
	await find("[data-secrets-password]");
});

const PLUGIN = "acme.forecast";
/** The key of `name`, as the tests' server has it. */
const saved = async (name: string) => (await kept()).filter((row) => row.name === name);

it("a key's page lists the plugins that asked, none allowed at first, and allows and takes back one", async () => {
	const page = await componentPage({ as: "owner" });
	const key = await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	const other = await addKey("QUIET_KEY", OTHER, EVERYWHERE);
	await pluginAsks(PLUGIN, "DEMO_KEY");
	await openList(page);
	await page.user.click(await find("[data-secrets-name=QUIET_KEY]"));
	await page.screen.findByText("No plugin has asked for it.");
	await page.user.click(await find("[data-secrets-back]"));
	await page.user.click(await find("[data-secrets-name=DEMO_KEY]"));
	await page.screen.findByText(/it is no lock/);
	await page.screen.findByText("Not installed · Shows the weather");
	const row = () => page.screen.getByRole("switch", { name: new RegExp(PLUGIN) });
	assert.equal(row().getAttribute("aria-checked"), "false");
	await page.loaded();
	await page.user.click(page.screen.getByText(PLUGIN));
	await waitFor(() => assert.equal(row().getAttribute("aria-checked"), "true"));
	assert.deepEqual([await mayRead(PLUGIN, key), await mayRead(PLUGIN, other)], [true, false]);
	await page.user.click(page.screen.getByText(PLUGIN));
	await waitFor(() => assert.equal(row().getAttribute("aria-checked"), "false"));
	assert.equal(await mayRead(PLUGIN, key), false);
});

it("a plugin's card allows a key there is, with a press and without its value", async () => {
	const page = await componentPage({ as: "owner" });
	const key = await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	page.render(<Card request={await pluginAsks(PLUGIN, "DEMO_KEY")} />);
	const line = await page.screen.findByText(/would get the value itself/);
	assert.doesNotMatch(line.textContent, /Agents in the place/, "where agents may use it stays");
	assert.equal(document.querySelectorAll("[data-secrets-value]").length, 0);
	assert.equal(await mayRead(PLUGIN, key), false);
	await page.user.click(await find("[data-secrets-plugin-allow]"));
	await find("[data-secrets-done]");
	assert.equal(await mayRead(PLUGIN, key), true);
	assert.ok(!holds(VALUE));
});

it("a plugin's card for a key in use says where it applies, and Allow says it too", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
	const allow = async () => (await find("[data-secrets-plugin-allow]")).textContent;
	await addKey("ONE_KEY", VALUE, only(shop.project));
	page.render(<Card request={await pluginAsks(PLUGIN, "ONE_KEY", shop.project)} />);
	assert.equal(await allow(), "Allow in Coffee shop");
	page.render(null);
	await addKey("TWO_KEY", VALUE, only(shop.project, blog.project));
	page.render(<Card request={await pluginAsks(PLUGIN, "TWO_KEY", shop.project)} />);
	assert.equal(await allow(), "Allow in 2 projects");
	await page.screen.findByText("The key applies in: Coffee shop, Travel blog.");
	page.render(null);
	await addKey("ALL_KEY", VALUE, EVERYWHERE);
	page.render(<Card request={await pluginAsks(PLUGIN, "ALL_KEY", shop.project)} />);
	assert.equal(await allow(), "Allow everywhere");
	await page.screen.findByText("The key applies everywhere: in every project and chat.");
});

it("a plugin's card takes a missing key, for its project alone, and says when it would widen another", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
	page.render(<Card request={await pluginAsks(PLUGIN, "DEMO_KEY", shop.project)} />);
	await page.screen.findByText(/Saving also lets the plugin/);
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await saved("DEMO_KEY")).map(({ scope }) => scope),
		[only(shop.project)],
	);
	assert.ok(!holds(VALUE));
	page.render(null);
	page.render(<Card request={await pluginAsks("acme.maps", "DEMO_KEY", blog.project)} />);
	await page.screen.findByText("You have a DEMO_KEY for Coffee shop.");
	await page.screen.findByText(/Agents in the place you allow can then use this key/);
	await page.user.click(page.screen.getByRole("button", { name: "Also allow in Travel blog" }));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await saved("DEMO_KEY")).map(({ scope }) => scope),
		[only(shop.project, blog.project)],
	);
});

it("a card allows only what it said: a key changed meanwhile is looked at again first", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
	const key = await addKey("DEMO_KEY", VALUE, only(shop.project));
	page.render(<Card request={await pluginAsks(PLUGIN, "DEMO_KEY", shop.project)} />);
	assert.equal((await find("[data-secrets-plugin-allow]")).textContent, "Allow in Coffee shop");
	await rescope(key, EVERYWHERE);
	await page.user.click(await find("[data-secrets-plugin-allow]"));
	await page.screen.findByText(/changed somewhere else meanwhile/, undefined, SOON);
	assert.equal(await mayRead(PLUGIN, key), false);
	await waitFor(() => assert.equal(text("[data-secrets-plugin-allow]"), "Allow everywhere"));
	await page.user.click(await find("[data-secrets-plugin-allow]"));
	await find("[data-secrets-done]");
	assert.equal(await mayRead(PLUGIN, key), true);
	page.render(null);

	// The same where a key kept elsewhere is offered, on a plugin's card and an agent's.
	for (const by of ["plugin", "agent"]) {
		const name = `${by.toUpperCase()}_KEY`;
		const other = await addKey(name, VALUE, only(shop.project));
		const request = by === "plugin" ? await pluginAsks(PLUGIN, name, blog.project) : await ask(blog.session, name);
		page.render(<Card request={request} />);
		await page.screen.findByText(`You have a ${name} for Coffee shop.`);
		await rescope(other, only(shop.project, root));
		await page.user.click(await find("[data-secrets-use]"));
		await page.screen.findByText(/changed somewhere else meanwhile/, undefined, SOON);
		assert.deepEqual((await saved(name))[0]!.scope, only(shop.project, root));
		assert.equal(await mayRead(PLUGIN, other), false);
		page.render(null);
	}
});

it("a card for a new value doesn't give it to more places than the key had when it opened", async () => {
	const page = await componentPage({ as: "owner" });
	const { project, session } = await makeProject(await rootOf(page), "Coffee shop");
	const key = await addKey("DEMO_KEY", VALUE, only(project));
	page.render(<Card request={await ask(session, "DEMO_KEY", { replaces: true })} />);
	await page.user.type(await find("[data-secrets-value]"), OTHER);
	await rescope(key, EVERYWHERE);
	await page.user.click(await find("[data-secrets-save]"));
	await page.screen.findByText(/changed somewhere else meanwhile/, undefined, SOON);
	assert.equal((await kept())[0]!.value, VALUE);
});

it("a card that allows a key in one project more says what comes along, and allows none that came since", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const [shop, blog] = [await makeProject(root, "Coffee shop"), await makeProject(root, "Travel blog")];
	const [box, late] = ["build-box", "late-box"] as [MachineId, MachineId];
	for (const by of ["plugin", "agent"]) {
		const name = `${by.toUpperCase()}_KEY`;
		const key = await addKey(name, VALUE, only(shop.project));
		await extendKey(key, { machine: box });
		await extendKey(key, { plugin: "acme.maps" });
		const request = by === "plugin" ? await pluginAsks(PLUGIN, name, blog.project) : await ask(blog.session, name);
		page.render(<Card request={request} />);
		const along = (await find("[data-secrets-along]")).textContent;
		assert.match(along, /also allowed on .*build-box.*plugins read it.*acme\.maps/);
		await extendKey(key, { machine: late });
		await page.user.click(await find("[data-secrets-use]"));
		await page.screen.findByText(/changed somewhere else meanwhile/, undefined, SOON);
		assert.deepEqual((await saved(name))[0]!.scope, only(shop.project));
		await waitFor(() => assert.match(text("[data-secrets-along]")!, /build-box.*late-box/), SOON);
		await page.user.click(await find("[data-secrets-use]"));
		await find("[data-secrets-done]");
		assert.deepEqual((await saved(name))[0]!.scope, only(shop.project, blog.project));
		assert.equal(await mayRead(PLUGIN, key), by === "plugin");
		page.render(null);
	}
});

it("a card keeps what was typed when the key was saved elsewhere meanwhile", async () => {
	const page = await componentPage({ as: "owner" });
	const { project, session } = await makeProject(await rootOf(page), "Coffee shop");
	for (const [name, request] of [
		["AGENT_KEY", await ask(session, "AGENT_KEY")],
		["PLUGIN_KEY", await pluginAsks(PLUGIN, "PLUGIN_KEY", project)],
	] as const) {
		page.render(<Card request={request} />);
		await find("[data-secrets-value]");
		await page.loaded();
		await page.user.type(await find("[data-secrets-value]"), VALUE);
		await addKey(name, OTHER, only(project));
		await page.user.click(await find("[data-secrets-save]"));
		await page.screen.findByText(/There is already a/, undefined, SOON);
		await page.loaded();
		assert.equal((await find<HTMLTextAreaElement>("[data-secrets-value]")).value, VALUE);
		assert.equal((await saved(name))[0]!.value, OTHER);
		page.render(null);
	}
});

it("a card that Secrets didn't make can only be declined", async () => {
	const page = await componentPage({ as: "owner" });
	await addKey("DEMO_KEY", VALUE, EVERYWHERE);
	page.render(<Card request={await forgedAsk(PLUGIN, "DEMO_KEY")} />);
	await find("[data-secrets-plugin-unknown]");
	assert.equal(document.querySelectorAll("[data-secrets-plugin-allow], [data-secrets-value]").length, 0);
});

it("the sidebar's row is the owner's alone, and opens the list", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Rail />);
	await page.user.click(await page.screen.findByRole("button", { name: "Secrets" }));
	await find("[data-secrets-none]");
	assert.ok(document.querySelector("[data-secrets-rail]") !== null, "the page under it stays");
});

it("the sidebar has no row for anybody else, an Admin either", async () => {
	const page = await componentPage({ as: "admin" });
	page.render(<Rail />);
	await find("[data-rail]");
	await page.loaded();
	assert.equal(document.querySelectorAll("[data-secrets-rail]").length, 0);
});

/** This plugin's part of the coding app's sidebar, without the rest. */
function Rail() {
	const section = useRegistry(CodingRailSections)?.find(({ part }) => part === "edgardo.secrets.rail");
	if (section === undefined) return null;
	const { component: Section } = section;
	return (
		<div data-rail="">
			<Section model={undefined as never} root={PI_WORKSPACE} />
		</div>
	);
}

/** The card's Save, and whether it can be pressed. */
const saveOf = () => {
	const button = document.querySelector<HTMLButtonElement>("[data-secrets-save]")!;
	return [button.textContent, (button.getAttribute("aria-disabled") ?? String(button.disabled)) !== "true"];
};

for (const by of ["an agent", "a plugin"] as const)
	it(`${by}'s card from outside any project chooses nothing by itself, and Save says where`, async () => {
		const page = await componentPage({ as: "owner" });
		const root = await rootOf(page);
		const { project } = await makeProject(root, "Coffee shop");
		const asked = async (name: string) =>
			by === "an agent" ? ask(await makeSession(root), name) : pluginAsks(PLUGIN, name);
		page.render(<Card request={await asked("DEMO_KEY")} />);
		await page.user.type(await find("[data-secrets-value]"), VALUE);
		await page.screen.findByText(/in no project|for no project/);
		await page.screen.findByText("Choose where it may be used.");
		assert.deepEqual(saveOf(), ["Save", false]);
		await page.user.keyboard("{Enter}");
		assert.deepEqual(await kept(), [], "Enter saves nothing either");
		await page.user.click(page.screen.getByRole("button", { name: "Everywhere" }));
		await waitFor(() => assert.deepEqual(saveOf(), ["Save for everywhere", true]));
		await page.user.click(page.screen.getByRole("button", { name: "Only in…" }));
		await waitFor(() => assert.deepEqual(saveOf(), ["Save", false]));
		await page.loaded();
		await page.user.click(await find("[data-secrets-place='Coffee shop']"));
		await waitFor(() => assert.deepEqual(saveOf(), ["Save for Coffee shop", true]));
		await page.user.click(await find("[data-secrets-save]"));
		await find("[data-secrets-done]");
		assert.deepEqual(
			(await kept()).map(({ scope }) => scope),
			[only(project)],
		);
	});

it("an open card follows a project's new name, and keeps what was typed", async () => {
	const page = await componentPage({ as: "owner" });
	const { project, session } = await makeProject(await rootOf(page), "Coffee shop");
	page.render(<Card request={await ask(session, "DEMO_KEY")} />);
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await waitFor(() => assert.deepEqual(saveOf(), ["Save for Coffee shop", true]));
	await rename(project, "Tea house");
	await waitFor(() => assert.deepEqual(saveOf(), ["Save for Tea house", true]));
	await page.screen.findByText("Only in Tea house");
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-value]")).value, VALUE);
});

it("an open card follows its chat out of its project: then nothing is chosen any more", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const { project, session } = await makeProject(root, "Coffee shop");
	page.render(<Card request={await ask(session, "DEMO_KEY")} />);
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await waitFor(() => assert.deepEqual(saveOf(), ["Save for Coffee shop", true]));
	await moveSession(session, project, root);
	await waitFor(() => assert.deepEqual(saveOf(), ["Save", false]));
	await page.screen.findByText("Choose where it may be used.");
	assert.equal((await find<HTMLTextAreaElement>("[data-secrets-value]")).value, VALUE);
});

it("two projects of one name in one place are told apart, on a card and in the list to choose from", async () => {
	const page = await componentPage({ as: "owner" });
	const root = await rootOf(page);
	const [first, second] = [await makeProject(root, "Shop"), await makeProject(root, "Shop")];
	await addKey("DEMO_KEY", VALUE, only(first.project));
	page.render(<Card request={await ask(second.session, "DEMO_KEY")} />);
	const there = (await page.screen.findByText(/You have a DEMO_KEY for Shop/)).textContent!;
	const here = (await find("[data-secrets-use]")).textContent!;
	const [from, to] = [/Shop.*[^.]/.exec(there)![0], /Shop.*/.exec(here)![0]];
	assert.notEqual(from, to);
	assert.match(`${from} ${to}`, /Shop \(made .+\) Shop \(made .+\)/);
});

it("a card for a missing key names the one machine it would allow", async () => {
	const page = await componentPage({ as: "owner" });
	const { session } = await makeProject(await rootOf(page), "Coffee shop");
	const machine = "another-machine" as MachineId;
	page.render(<Card request={await ask(session, "DEMO_KEY", { machine })} />);
	await page.screen.findByText(/on another machine \(another-machine\)/);
	await page.user.type(await find("[data-secrets-value]"), VALUE);
	await page.user.click(await find("[data-secrets-save]"));
	await find("[data-secrets-done]");
	assert.deepEqual(
		(await kept()).map(({ machines }) => machines),
		[[machine]],
	);
});
