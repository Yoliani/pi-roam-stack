// Tagging a captain from a real composer in the coding app, in a page of a real browser on a real server: the `@` list,
// the chip, and how a captain's answer, a note and a tag in its own chat are drawn.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { MentionTypes } from "@earendil-works/pi-roam/v1/web/mentions";
import { EntryRenderers } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type ComponentType, useState } from "react";
import { faceUrl } from "../faces.ts";
import { CaptainMention, CaptainPost, FromChat, TagNote } from "../tag.ts";
import { LearnedRule, QuietTurn, RuleTakenBack } from "../turns.ts";
import { crewRules, learned, makeCaptain } from "./captain-world.node.ts";

type Found = {
	readonly query: string;
	readonly done: boolean;
	readonly items: readonly { readonly label: string; readonly icon?: ComponentType }[];
};

/** What the captains' part of the `@` list finds for `query`. */
function List({ query, workspace }: { readonly query: string; readonly workspace: string }) {
	const Source = useRegistry(MentionTypes)?.get(CaptainMention.name)?.value.page.source;
	const [found, setFound] = useState<Found>();
	const where = { workspace } as never;
	return (
		<>
			{Source === undefined ? null : (
				<Source base purpose="insert" query={query} report={setFound as never} scope={where} where={where} />
			)}
			{found?.items.map(({ icon: Icon, label }) => (Icon === undefined ? null : <Icon key={label} />))}
			<output data-done={found?.done}>{found?.items.map(({ label }) => label).join()}</output>
		</>
	);
}
const listed = () => document.querySelector("output")?.textContent;

for (const [as, sees] of [
	["participant", "Storefront"],
	["viewer", ""],
] as const)
	it(`offers a ${as} of a captain's place ${sees === "" ? "no captain" : "the captain"} in the @ list`, async () => {
		const page = await componentPage({ as });
		await makeCaptain(page.team);
		page.render(<List query="st" workspace={page.team} />);
		await waitFor(() => assert.ok(document.querySelector('output[data-done="true"]') !== null));
		await page.loaded();
		assert.equal(listed(), sees);
		if (sees !== "") {
			await waitFor(() => assert.ok(document.querySelector("img") !== null));
			const { width, height } = document.querySelector("img")!.getBoundingClientRect();
			assert.deepEqual([width, height], [20, 20], "its face is no larger than an icon");
		}
		page.render(<List query="xyz" workspace={page.team} />);
		await waitFor(() => assert.equal(listed(), ""));
	});

/** `entry` as every transcript draws it. */
function Drawn({ entry }: { readonly entry: { readonly kind: string; readonly data: unknown } }) {
	const Render = useRegistry(EntryRenderers)?.get(entry.kind)?.value.component;
	return Render === undefined ? null : <Render {...({ entry } as never)} />;
}

for (const as of ["editor", "viewer"] as const)
	it(`shows a rule the captain learned in its exact words, ${as === "editor" ? "with a way to take it back" : "and a reader nothing to change"}`, async () => {
		const page = await componentPage({ as });
		const { captain } = await makeCaptain(page.team);
		await learned(captain, "Write **short** reports");
		const data = { captain, rule: "Write **short** reports", crew: true };
		page.render(<Drawn entry={{ kind: LearnedRule.kind, data }} />);
		const line = () => document.querySelector('[data-captain-learned="crew"]')?.textContent ?? "";
		await waitFor(() => assert.match(line(), /Noted in Crew rules: “Write \*\*short\*\* reports”/));
		await page.loaded();
		const button = () => page.screen.queryByRole("button", { name: "Take back" });
		if (as === "viewer") return assert.ok(button() === null);
		await waitFor(() => assert.ok(button() !== null));
		await page.user.click(button()!);
		await waitFor(() => assert.ok(button() === null));
		assert.doesNotMatch(await crewRules(captain), /short/);
		assert.match(await crewRules(captain), /worktree/, "the others stay");
		// One that isn't there any more offers nothing.
		page.render(null);
		page.render(<Drawn entry={{ kind: LearnedRule.kind, data }} />);
		await waitFor(() => assert.match(line(), /Noted/));
		await page.loaded();
		assert.ok(button() === null);
		page.render(<Drawn entry={{ kind: RuleTakenBack.kind, data: { who: "Ana", rule: "Be brief", crew: false } }} />);
		await waitFor(() => assert.ok(page.screen.queryByText("Ana took back: “Be brief”") !== null));
	});

it("draws a captain's answer with its face, loading no picture it names, and says why there is none", async () => {
	const page = await componentPage({ as: "participant" });
	const captain = "w1";
	const text = "**Done.** ![shot](https://example.com/a.png)\n\n<b onclick=x>raw</b>";
	page.render(<Drawn entry={{ kind: CaptainPost.kind, data: { captain, face: "drawn:3", text } }} />);
	await waitFor(() => assert.ok(document.querySelector("[data-captain-post] strong") !== null));
	const images = [...document.querySelectorAll<HTMLImageElement>("[data-captain-post] img")];
	assert.deepEqual(
		images.map(({ src }) => src),
		[faceUrl("drawn:3", captain)],
	);
	assert.equal(document.querySelectorAll("[data-captain-post] b").length, 0);
	for (const [why, words] of [
		["may", /only people it takes instructions from/],
		["away", /archived/],
		["open", /hasn't answered yet/],
	] as const) {
		page.render(<Drawn entry={{ kind: TagNote.kind, data: { captain, name: "Web", why } }} />);
		await waitFor(() => assert.match(document.querySelector("[data-captain-tag-note]")?.textContent ?? "", words));
	}
	page.render(<Drawn entry={{ kind: QuietTurn.kind, data: {} }} />);
	await waitFor(() => assert.match(document.querySelector("[data-captain-quiet]")?.textContent ?? "", /starts fresh/));
	const from = { chat: "s1", tag: 4, name: "Checkout", who: "Ana", said: "can you\ntake this?" };
	page.render(<Drawn entry={{ kind: FromChat.kind, data: from }} />);
	await waitFor(() => assert.ok(page.screen.queryByRole("link", { name: "Ana tagged it in Checkout" }) !== null));
	assert.match(document.querySelector("[data-captain-from-chat]")?.textContent ?? "", /can you\ntake this\?/);
});
