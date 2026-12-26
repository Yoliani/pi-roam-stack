// Vision's settings and its calls' words in a page of a real browser, on a real server with the scripted models.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { MessageData } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart, useMessageText } from "@earendil-works/pi-roam/v1/web";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { DEFAULTS, VisionKind, type VisionSettings } from "../contract.ts";
import { VisionMake } from "../settings.tsx";
import { card } from "../web.tsx";
import { ScriptedProvider } from "./models/contract.ts";

const where = () => document.querySelector("[data-vision-where]")?.textContent;

/** A page with a place's own Vision settings; with `models`, Pi has a provider whose models can see. */
async function open(options: ComponentPageOptions & { readonly models?: boolean; readonly settings?: VisionSettings }) {
	const { models = true, settings = DEFAULTS, ...rest } = options;
	const page = await componentPage(rest);
	if (models) await page.make(ScriptedProvider, { name: "Scripted" });
	const thing = await page.make(VisionKind, { name: "Vision", input: settings });
	page.render(<ThingPart part="Settings" thing={thing} workspace={page.team} />);
	return { page };
}

const row = (page: ComponentPage, name: RegExp) => page.screen.findByRole("switch", { name });

it("says which model looks, who gets the pictures and what one costs; a person picks another", async () => {
	const { page } = await open({});
	await waitFor(() => assert.match(where() ?? "", /sent to Scripted\. About \$0\.0082 a picture/));
	await page.screen.findByText("Eyes Pro");
	await page.user.click(await row(page, /automatically/));
	const trigger = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-providers-model-trigger]");
		assert.ok(found !== null);
		return found;
	});
	await page.user.click(trigger);
	const options = await waitFor(() => {
		const found = page.screen.getAllByRole("option").map((option) => option.textContent ?? "");
		assert.ok(found.length > 0);
		return found;
	});
	assert.equal(options.length, 4, `only models that see: ${options.join(", ")}`);
	await page.user.click(await page.screen.findByRole("option", { name: /Eyes Plan/ }));
	await waitFor(() => assert.match(where() ?? "", /sent to Scripted\. The price isn't known/));
	await page.loaded();
});

it("switched off, it shows only the switch", async () => {
	const { page } = await open({});
	await waitFor(() => assert.ok(where() !== undefined));
	await page.user.click(await row(page, /Ask about pictures/));
	await waitFor(() => assert.equal(page.screen.getAllByRole("switch").length, 1));
	assert.equal(where(), undefined);
	await page.loaded();
});

it("says so when no model can see", async () => {
	const { page } = await open({ models: false });
	await page.screen.findByText(/None of your model providers/);
	assert.equal(page.screen.getAllByRole("switch").length, 1, "nothing to choose from");
	await page.loaded();
});

it("a model gone from its provider is named as gone, and automatic takes over again", async () => {
	const model = { provider: "gone", model: "gone" } as never;
	const { page } = await open({ settings: { on: true, model } });
	await page.screen.findByText(/isn't offered here any more/);
	await page.user.click(await row(page, /automatically/));
	await waitFor(() => assert.match(where() ?? "", /Scripted/));
	await page.loaded();
});

it("a reader sees the settings and can't change them", async () => {
	const { page } = await open({ as: "viewer" });
	await waitFor(() => assert.match(where() ?? "", /Scripted/));
	for (const each of page.screen.getAllByRole("switch"))
		assert.ok(
			each.hasAttribute("disabled") ||
				each.getAttribute("aria-disabled") === "true" ||
				each.getAttribute("aria-readonly") === "true",
		);
	await page.loaded();
});

it("speaks Spanish", async () => {
	const { page } = await open({ language: "es" });
	await waitFor(() => assert.match(where() ?? "", /se envían a Scripted\. Unos .*0[.,]0082.* por imagen/));
	await page.screen.findByText("Elegir el modelo automáticamente");
	await page.loaded();
});

it("a place's own settings start from those it overrides, its model included", async () => {
	const model = { provider: "p", model: "m" } as never;
	const page = await componentPage();
	const thing = await page.make(VisionKind, { name: "Vision", input: { on: true, model } });
	const states: unknown[] = [];
	page.render(
		<VisionMake
			blocked={false}
			onState={(state) => void states.push(state)}
			overrides={thing}
			workspace={page.team}
		/>,
	);
	await page.user.click(await page.screen.findByRole("checkbox", { name: /Ask about pictures/ }));
	await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { on: false, model } }));
	await page.loaded();
});

const callOf = (args: object, details?: object): ToolCall => ({
	name: "edgardo__vision__look",
	toolCall: "c1",
	args: { kind: "object", value: args as never },
	status: "done",
	session: ids.session("s1"),
	output: "",
	...(details === undefined ? {} : { details: details as never }),
	images: [],
	diagnostics: [],
});

it("a call's step names the picture, who looked and what it cost; half-written arguments are no failure", async () => {
	const page = await componentPage({ builtIns: ["preferences", "things", "transcript"] });
	function Words({ of }: { readonly of: readonly (MessageData | string | undefined)[] }) {
		const text = useMessageText();
		return of.map((each) => {
			const words = typeof each === "object" ? text(each) : each;
			return <p key={words}>{words}</p>;
		});
	}
	const one = callOf(
		{ paths: ["/a/shot.png"], question: "What?" },
		{ model: "Eyes", provider: "Ann's", cost: 0.0042 },
	);
	page.render(<Words of={[card.describe!(one).verb, card.running!(one).verb, card.description!(one)]} />);
	await page.screen.findByText("Looked at shot.png");
	await page.screen.findByText("Looking at shot.png");
	await page.screen.findByText("Eyes, Ann's · $0.0042");
	const free = callOf({ paths: ["a.png", "b.png"] }, { model: "Eyes", provider: "Ann's", cost: null });
	page.render(<Words of={[card.describe!(free).verb, card.description!(free)]} />);
	await page.screen.findByText("Looked at 2 pictures");
	await page.screen.findByText("Eyes, Ann's · price unknown");
	for (const args of [{}, { paths: "shot" }, { paths: [null] }])
		assert.equal(card.describe!(callOf(args)).object, undefined);
	assert.equal(card.description!(callOf({}, { model: 1 })), undefined);
});
