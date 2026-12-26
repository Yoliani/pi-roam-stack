// The owner's list and an agent's card in a page of a real browser, on a real server with the real vault: a value shows
// only when asked for and goes again, nothing is deleted without a yes, and nobody but the owner is offered anything.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { PI_WORKSPACE, Request, type RequestId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRegistry, useRequest, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { SecretsSheet } from "../key-list.tsx";
import { OwnKeys } from "../own.ts";
import {
	addKey,
	ask,
	forgedAsk,
	kept,
	makeProject,
	makeSession,
	mayRead,
	moveSession,
	pluginAsks,
	rename,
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
