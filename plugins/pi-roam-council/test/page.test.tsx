// A council's form, its page and a discussion on it, in a page of a real browser on a real server.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Settings, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type CouncilId, CouncilKind, type DiscussionId } from "../contract.ts";
import { COUNCILS_SECTION } from "../rail.tsx";
import { CouncilScreen, READ } from "../screen.tsx";
import { council, discussionsOf, models, put, removeThing, setupOf } from "./world.node.ts";

const OUTCOME =
	"## ANSWER\nKeep one service.\n\n## AGREED\nNONE\n\n## DISPUTED\n- When to split: A never, B now.\n\n## SETTLE\n- Count the waits.";
const RULES = [
	{ when: "## DISPUTED", answer: OUTCOME, cost: 0.02 },
	{
		model: "heron",
		when: "The other members said",
		answer: "POSITION: Keep one for now.\nCHANGED: yes - the waits are few\n\nHeron moved.",
		cost: 0.01,
	},
	{ model: "heron", answer: "POSITION: Split now.\n\nHeron's reasons.", cost: 0.01 },
	{
		model: "larch",
		answer:
			"POSITION: Never split.\nCHANGED: no\n\nLarch's reasons. ![x](https://example.com/x.png) <script>window.bad = 1</script>",
		cost: 0.03,
	},
	{ model: "quartz", error: "over capacity" },
];

const open = (as: "editor" | "viewer" = "editor") => componentPage({ as });

/** The page with its address in its own state. */
function Screen({ workspace, thing, start }: { workspace: WorkspaceId; thing: CouncilId; start: DiscussionId | null }) {
	const [value, set] = useState(start);
	const hold = useThing(CouncilKind, workspace, thing, READ);
	if (hold.kind !== "ready") return null;
	return (
		<CouncilScreen
			held={hold.held}
			route={{ value, inner: [], go: set, replace: set }}
			thing={thing}
			workspace={workspace}
		/>
	);
}
const show = (page: ComponentPage, thing: CouncilId, start: DiscussionId | null = null) =>
	page.render(<Screen key={start} start={start} thing={thing} workspace={page.team} />);
/** Presses the one button `name` once what the page still loads can't move it. */
const press = async (page: ComponentPage, name: string | RegExp) => {
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
/** Waits for the outcome: Markdown keeps its last words together in an element of their own. */
const outcome = () =>
	waitFor(
		() => assert.match(document.querySelector("[data-council-outcome]")?.textContent ?? "", /Keep one service\./),
		{
			timeout: 30_000,
		},
	);
const members = () => [...document.querySelectorAll<HTMLElement>("[data-council-member]")];
const member = (letter: string) => document.querySelector<HTMLElement>(`[data-council-member="${letter}"]`)!;
const part = (name: string) => document.querySelector<HTMLElement>(`[data-council-part="${name}"]`)!;

it("sets one up in two presses, with models of its own choice", async () => {
	const page = await open();
	await models(page.team, page.person, []);
	const Section = COUNCILS_SECTION.component;
	page.render(<Section model={undefined as never} root={page.team} />);
	await press(page, "New council");
	await waitFor(() => assert.equal(document.querySelectorAll("[data-council-seat]").length, 3));
	await page.screen.findByText(/^7 model calls · roughly \$/);
	await press(page, "Add a member");
	await press(page, "Remove member A");
	assert.equal(document.querySelectorAll("[data-council-seat]").length, 3);
	const [first] = await page.screen.findAllByRole("textbox", { name: "Its part (optional)" });
	await page.user.type(first!, "Doubt it");
	await press(page, /^(Make|Create)/);
	const link = await page.screen.findByRole("link", { name: "Council" });
	const thing = /\/t\/([^/?]+)/.exec(link.getAttribute("href")!)![1] as CouncilId;
	const setup = await setupOf(page.team, thing);
	assert.equal(setup.members.length, 3);
	assert.equal(setup.members[0]!.role, "Doubt it");
	assert.deepEqual([setup.rounds, setup.chair], [2, { kind: "member", member: 0 }]);
});

it("says what a question takes, shows the outcome with what stays disputed, who is missing and who moved", async () => {
	const page = await open();
	const { provider } = await models(page.team, page.person, RULES);
	const thing = await council(page.team, page.person, provider);
	show(page, thing);
	await page.screen.findByText("Nothing asked yet.");
	await page.screen.findByText(/^7 model calls · roughly \$0\.\d\d, an estimate · 2 on a plan or price unknown$/);
	assert.ok(page.screen.getByRole("button", { name: "Start" }).hasAttribute("disabled"));
	await page.user.type(await page.screen.findByRole("textbox", { name: "What should they discuss?" }), "One or many?");
	await press(page, "3");
	await page.screen.findByText(/^10 model calls/);
	await press(page, "2");
	await press(page, "Start");
	await page.screen.findByRole("heading", { name: "One or many?" });
	await outcome();
	assert.match(part("disputed").textContent!, /A never, B now/);
	assert.match(part("agreed").textContent!, /On nothing that all of them said/);
	assert.match(part("settle").textContent!, /Count the waits/);
	assert.deepEqual(
		members().map((card) => card.dataset.councilMember),
		["A", "B", "C"],
	);
	assert.match(member("B").textContent!, /Heron Pro.*Changed its mind.*Keep one for now\..*the waits are few/);
	assert.ok(member("A").querySelector("[data-council-changed]") === null);
	assert.ok(!member("A").textContent!.includes("Larch's reasons"), "its reasons are folded");
	await press(page, "Read their reasons");
	await waitFor(() => assert.match(member("A").textContent!, /Larch's reasons/));
	assert.ok(member("A").querySelector("img[src*='example.com']") === null, "no picture is loaded");
	assert.equal((window as { bad?: number }).bad, undefined);
	assert.match(member("C").textContent!, /No answer\. Its model failed\./, "missing in the round after, too");
	await press(page, "Round 1: alone");
	await waitFor(() => assert.match(member("B").textContent!, /Split now/));
	assert.match(member("C").textContent!, /No answer\. Its model failed\.over capacity/);
	await page.screen.findByText("Cost $0.10");
	await page.screen.findByText(/^3 model calls, the new summary among them/);
	await press(page, "Ask it again");
	await waitFor(async () => assert.equal((await discussionsOf(page.team, thing))[0]!.state, "done"));
	await page.screen.findByRole("textbox", { name: "Ask a follow-up" });
	await press(page, "Discussions");
	await page.screen.findByRole("button", { name: /^One or many\?/ });
});

it("stops one under way, goes on with what is missing, and removes it", async () => {
	const page = await open();
	const { provider } = await models(page.team, page.person, [
		{ model: "heron", answer: "POSITION: Quick." },
		{ ms: 60_000 },
	]);
	const thing = await council(page.team, page.person, provider);
	show(page, thing, await put(page.team, thing, "Slow?"));
	await page.screen.findByText("Round 1 of 2 · 1 of 3 have answered", undefined, { timeout: 30_000 });
	await press(page, "Stop");
	await page.screen.findByText(/^You stopped it\./);
	await page.screen.findByRole("button", { name: "Go on (6 model calls)" });
	await press(page, "Remove this discussion");
	await page.user.click(document.querySelector("[data-things-confirm-go]")!);
	await page.screen.findByText("Nothing asked yet.");
	assert.deepEqual(await discussionsOf(page.team, thing), []);
});

it("keeps a question from starting while a model is gone, and lets the council be changed", async () => {
	const page = await open();
	const gone = await models(page.team, page.person, []);
	const { provider } = await models(page.team, page.person, []);
	const thing = await council(page.team, page.person, provider, {
		members: ["larch", "heron"].map((id, at) => ({
			model: { provider: at === 0 ? gone.provider : provider, model: id as never, thinking: "off" as const },
			role: "",
		})),
		chair: { kind: "member", member: 1 },
	});
	await removeThing(gone.provider);
	show(page, thing);
	await page.screen.findByText("larch can't be used here any more. Change the council to go on.");
	await page.user.type(await page.screen.findByRole("textbox", { name: "What should they discuss?" }), "Go?");
	assert.ok(page.screen.getByRole("button", { name: "Start" }).hasAttribute("disabled"));
	page.render(<Settings target={{ kind: "thing", workspace: page.team, thing }} />);
	const [first] = await page.screen.findAllByRole("textbox", { name: "Its part (optional)" });
	await page.user.type(first!, "Doubt it");
	await press(page, "Save");
	await page.screen.findByText("Saved");
	assert.equal((await setupOf(page.team, thing)).members[0]!.role, "Doubt it");
});

it("lets a viewer read and not ask", async () => {
	const page = await open("viewer");
	const { provider } = await models(page.team, page.person, RULES);
	// Somebody else's: a maker is Admin of what they made.
	const thing = await council(page.team, null, provider, { rounds: 1 });
	const discussion = await put(page.team, thing, "Mine?");
	await waitFor(async () => assert.equal((await discussionsOf(page.team, thing))[0]!.state, "done"), {
		timeout: 30_000,
	});
	show(page, thing);
	await page.screen.findByText("You can read this council's discussions, not ask it.");
	assert.ok(document.querySelector("[data-council-ask]") === null);
	show(page, thing, discussion);
	await outcome();
	await page.loaded();
	const names = page.screen.getAllByRole("button").map((button) => button.textContent);
	assert.ok(!names.some((name) => /Ask it again|Start|Remove/.test(name ?? "")), names.join());
});
