// A service's logo: whose it is goes by where the server is, never by the name others gave it.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { FEATURED } from "../added.ts";
import { fileOf } from "../web/logos.tsx";
import { Tile } from "../web/parts.tsx";

it("draws a known service's logo from a file of the plugin", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<Tile name="Linear" service="added-1" url="https://mcp.linear.app/mcp" />);
	const picture = await waitFor(() => {
		const found = document.querySelector("img");
		assert.ok(found);
		return found;
	});
	await waitFor(() => assert.ok(picture.complete && picture.naturalWidth > 0));
	assert.equal(new URL(picture.src).hostname, location.hostname, "from this Pi, not from the service");
	assert.doesNotMatch(document.body.textContent, /L/);
});

it("gives a stranger's server called Linear a letter", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<Tile name="Linear" service="added-1" url="https://linear.app.example.com/mcp" />);
	await page.screen.findByText("L");
	assert.ok(document.querySelector("img, [data-logo]") === null);
});

it("knows a logo by its whole domain only", () => {
	for (const { name, url } of FEATURED) assert.ok(fileOf(new URL(url).host), name);
	assert.ok(fileOf("MCP.Notion.com"));
	for (const host of [
		"notlinear.app",
		"linear.app.",
		"app",
		"",
		"constructor",
		"someone.up.railway.app",
		"x.workers.dev",
	])
		assert.equal(fileOf(host), undefined, host);
});
