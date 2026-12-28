// Connected services in the composer's `@` list: which are there, what each says, and that one that isn't connected keeps
// out of the way until it is named.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { Found, SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { BEARER } from "../added.ts";
import type { App } from "../app-mention.ts";
import { ConnectionsKind, Mine } from "../contract.ts";
import type { ServiceId } from "../services.ts";
import { Source } from "../web/app-mention.tsx";

const added = (title: string) => ({
	service: `added-${title.toLowerCase()}` as ServiceId,
	title,
	url: `https://${title.toLowerCase()}.invalid/mcp`,
	from: "",
	signIn: "none" as const,
	header: BEARER,
});

async function listed() {
	const page = await componentPage({ as: "editor" });
	const thing = await page.make(ConnectionsKind, { name: "Shared connections" });
	await page.host.root(async (ctx) => {
		await (await ctx.get(Mine, {})).add(added("Diary"), ctx);
		const held = withTicks(await ctx.get(ConnectionsKind.contract, { workspace: page.team, thing }), "edit");
		await held!.add(added("Wiki"), ctx);
	}, BACKGROUND_CONTEXT);
	const rows = async (query: string, enough: (found: Found<App>) => boolean, more: object = {}) => {
		let last: Found<App> | undefined;
		const props = {
			query,
			where: { workspace: page.team },
			scope: { workspace: page.team },
			base: true,
			purpose: "insert",
			report: (found: Found<App>) => {
				last = found;
			},
			...more,
		} as unknown as SourceProps<App>;
		page.render(<Source {...props} />);
		await waitFor(() => assert.ok(last?.query === query && last.done && enough(last)));
		return last!.items.map(({ hint, label }) => [label, hint]);
	};
	return { page, rows };
}

it("lists the person's own and the place's, each with whose it is, and leads to one that isn't connected", async () => {
	const { rows } = await listed();
	const two = (found: Found<App>) => found.items.length >= 2;
	assert.deepEqual((await rows("", two)).sort(), [
		["Diary", "Only for you"],
		["Wiki", "Shared with the team"],
	]);
	assert.deepEqual(await rows("dia", ({ items }) => items.length > 0), [["Diary", "Only for you"]]);
	assert.deepEqual(await rows("gmail", ({ items }) => items.length > 0), [["Gmail", "Not connected"]]);
	for (const short of ["x", "li", "no"]) assert.deepEqual(await rows(short, () => true), [], short);
	assert.deepEqual(await rows("wiki", () => true, { purpose: "open" }), [], "the command menu has its own");
	assert.deepEqual(await rows("wiki", () => true, { base: false }), []);
});

it("leaves the person's own out of a chat that isn't theirs alone", async () => {
	const { page, rows } = await listed();
	// Any place the person has no role of their own in stands for such a chat.
	const where = { workspace: page.team, session: page.pi as WorkspaceId };
	assert.deepEqual(await rows("", ({ items }) => items.length > 0, { where }), [["Wiki", "Shared with the team"]]);
});
