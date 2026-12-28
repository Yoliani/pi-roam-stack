// The form and the page for an automation that waits for GitHub.
// roam-test: server test/pulls-page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import type { AutomationId } from "../own.ts";
import { AutomationsScreen, type Shown } from "../page.tsx";
import { halt, hear, there } from "./github.node.ts";
import { makeProject, stored } from "./world.node.ts";

function Screen({ workspace, start }: { readonly workspace: WorkspaceId; readonly start: Shown }) {
	const [value, set] = useState(start);
	return (
		<div data-shown={"automation" in value ? value.automation : ""}>
			<AutomationsScreen route={{ value, inner: [], go: set, replace: set }} workspace={workspace} />
		</div>
	);
}
const press = async (page: ComponentPage, name: string | RegExp) => {
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
const field = (page: ComponentPage, name: string) => page.screen.findByRole("textbox", { name });
/** The form, all filled in but for GitHub's part. */
async function form(page: ComponentPage) {
	await makeProject(page.team, page.person);
	page.render(<Screen start={{ kind: "new" }} workspace={page.team} />);
	await page.user.type(await field(page, "Name"), "Red checks");
	await page.user.type(await field(page, "Task"), "Find out why");
	await press(page, /^Project/);
	await page.user.click(await page.screen.findByText(/Webshop/));
}
const shown = () => document.querySelector("[data-shown]")?.getAttribute("data-shown") as AutomationId;

it("sets one from the form, says what is missing or wrong, and shows what started a run", async () => {
	const page = await componentPage({ as: "owner" });
	await form(page);
	await press(page, "On GitHub");
	await press(page, "Create");
	await page.screen.findByText("Give the repository as owner/name.");
	await page.user.type(await field(page, "Repository"), "https://github.com/acme/shop/pulls");
	await page.user.type(await field(page, "Only this branch"), "a b");
	await press(page, "Create");
	await page.screen.findByText("That can't be a branch's name.");
	await page.user.clear(await field(page, "Only this branch"));
	await there({ kind: "gone", detail: "" });
	await press(page, "Create");
	await page.screen.findByText(/^Not set: the repository isn't there/);
	assert.deepEqual(await stored(page.person), []);
	await there(null);
	await press(page, "Create");
	await page.screen.findByText("When checks fail in acme/shop");
	await page.screen.findByText("Waits for GitHub");
	const [made] = await stored(page.person);
	assert.deepEqual(made!.when, {
		kind: "github",
		host: "github.com",
		owner: "acme",
		repo: "shop",
		event: "checks",
		branch: "",
	});
	await hear([], { kind: "signedOut", detail: "" });
	await page.screen.findByText(/^Hears nothing: gh isn't signed in/);
	await page.screen.findByText(/^It tries again by itself/);
	const url = "https://github.com/acme/shop/pull/12/checks";
	const place = { number: 12, title: "Faster cart", branch: "faster-cart", by: "", url };
	const what = { event: "checks", at: Date.now() as never, ready: true, watched: false } as const;
	await hear([{ id: "1", name: "CI / test", ...what, ...place }]);
	const link = await page.screen.findByRole("link", { name: "#12 Faster cart" });
	assert.equal(link.getAttribute("href"), url);
	await page.screen.findByText("Failed: CI / test");
	await halt(shown(), "often");
	await hear([]);
	await press(page, "Resume");
	await page.screen.findByRole("button", { name: "Pause" });
});

it("asks for no branch where a review is waited for, and opens the form again as it was", async () => {
	const page = await componentPage({ as: "owner" });
	await form(page);
	await press(page, "On GitHub");
	await page.user.type(await field(page, "Repository"), "git.example.com/acme/shop");
	await press(page, "My review is asked for");
	assert.ok(page.screen.queryByRole("textbox", { name: "Only this branch" }) === null);
	await press(page, "Create");
	await page.screen.findByText("When your review is asked for in git.example.com/acme/shop");
	await press(page, "Edit");
	assert.equal(((await field(page, "Repository")) as HTMLInputElement).value, "git.example.com/acme/shop");
	assert.equal(
		page.screen.getByRole("button", { name: "My review is asked for" }).getAttribute("aria-pressed"),
		"true",
	);
});

it("doesn't offer GitHub to anybody but the Pi's owner", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<Screen start={{ kind: "new" }} workspace={page.team} />);
	await page.screen.findByRole("button", { name: "On a clock" });
	await page.loaded();
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "On GitHub" }) === null));
});
