// The button and its panel, against a server the test plays.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, type PageStandInsOptions, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { type AgentId, type AgentUsage, Usage } from "../contract.ts";
import { UsageSummary } from "../usage-button.tsx";
import { UsagePanel } from "../usage-panel.tsx";
import { useUsage } from "../use-usage.ts";
import web from "../web.tsx";

let page: PageStandIns;
let asked: { agent: AgentId; maxAge: number }[];

const HOUR = 3_600_000;
const FULL: Record<AgentId, AgentUsage> = {
	claude: {
		agent: "claude",
		plan: "max",
		readAt: Date.now(),
		windows: [
			{ id: "session", kind: "session", used: 91.5, resetsAt: Date.now() + 2 * HOUR },
			{ id: "weekly:Fable", kind: "weekly", scope: "Fable", used: 0, resetsAt: Date.now() + 9 * HOUR },
		],
	},
	codex: { agent: "codex", windows: [], problem: { kind: "signed-out", detail: "" } },
	antigravity: { agent: "antigravity", windows: [], problem: { kind: "not-installed", detail: "" } },
};

function Page() {
	const usage = useUsage();
	return usage === undefined ? (
		<p>nothing</p>
	) : (
		<>
			<UsageSummary onClick={() => usage.read(0)} usage={usage} />
			<UsagePanel usage={usage} />
		</>
	);
}

async function show(answers: Record<AgentId, AgentUsage>, owner = true, more: Partial<PageStandInsOptions> = {}) {
	asked = [];
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			serve: [
				{
					serve: (host) =>
						host.serve(
							Usage,
							() => ({
								read: async (args) => {
									asked.push(args);
									return answers[args.agent];
								},
							}),
							{ admit: () => constant(owner ? allow({}) : deny("owner only")) },
						),
				},
			],
			...more,
		},
		context,
	);
	page.render(<Page />);
}
afterEach(() => page.close(context));

const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

it("shows the limit that runs out first on the button, and every agent in the panel", async () => {
	await show(FULL);
	await page.screen.findByRole("button", { name: "Usage limits: Claude Code, Session, 8% left" });
	await waitFor(() => assert.match(text("[data-usage-agent=codex]"), /Run codex login/));
	assert.match(text("[data-usage-limit=session]"), /Session.*8% left.*resets in (2h|1h 5\dm)/);
	// Untouched: nothing to reset. Not installed: not shown.
	assert.doesNotMatch(text('[data-usage-limit="weekly:Fable"]'), /resets/);
	assert.ok(document.querySelector("[data-usage-agent=antigravity]") === null);
	assert.deepEqual(page.errors, []);
});

it("reads anew when asked", async () => {
	await show(FULL);
	await page.user.click(await page.screen.findByRole("button", { name: /8% left/ }));
	await waitFor(() => assert.equal(asked.filter(({ maxAge }) => maxAge === 0).length, 3));
});

it("shows nothing to a reader who is not the owner", async () => {
	await show(FULL, false);
	await page.screen.findByText("nothing");
	assert.deepEqual(asked, []);
});

it("speaks Spanish, and says the day and time a limit starts over", async () => {
	await show(FULL, true, { facets: [{ name: "edgardo.usage", facet: web }], builtIns: ["chrome", "things"] });
	page.behavior.setLanguage("es");
	await page.screen.findByRole("button", { name: "Límites de uso: Claude Code, Sesión, queda el 8%" });
	const reset = document.querySelector('[data-usage-limit="session"] [title]');
	assert.match(reset?.getAttribute("title") ?? "", /\d:\d\d/);
});
