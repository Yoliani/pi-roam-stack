// The button and its panel in a page of a real browser, on a server whose CLIs are stand-ins. What the panel says of an
// agent without limits is drawn from readings of the test's own: which CLIs this machine has decides nothing here.
// roam-test: server test/usage-clis.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { AgentUsage } from "../contract.ts";
import { UsageSummary } from "../usage-button.tsx";
import { UsagePanel } from "../usage-panel.tsx";
import { useUsage } from "../use-usage.ts";

const HOUR = 3_600_000;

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

/** What the page asked the server to read. */
const asked = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "read").map(({ args }) => args[0] as { maxAge: number });

const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

it("shows the limit that runs out first on the button, and the agents' limits in the panel", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["things"] });
	page.render(<Page />);
	await page.screen.findByRole("button", { name: "Usage limits: Claude Code, Session, 8% left" });
	await page.loaded();
	assert.match(text("[data-usage-agent=claude] [data-usage-limit=session]"), /Session.*8% left.*resets in 1h 1\dm/);
	assert.match(text("[data-usage-agent=codex]"), /88% left/);
	assert.match(text("[data-usage-agent=antigravity]"), /38% left/);
});

it("says how to sign in, leaves out what isn't installed, and names no reset of an untouched limit", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["things"] });
	const now = Date.now();
	const agents: AgentUsage[] = [
		{
			agent: "claude",
			readAt: now,
			windows: [
				{ id: "session", kind: "session", used: 91.5, resetsAt: now + 2 * HOUR },
				{ id: "weekly:Fable", kind: "weekly", scope: "Fable", used: 0, resetsAt: now + 9 * HOUR },
			],
		},
		{ agent: "codex", windows: [], problem: { kind: "signed-out", detail: "" } },
		{ agent: "antigravity", windows: [], problem: { kind: "not-installed", detail: "" } },
	];
	page.render(<UsagePanel usage={{ agents, pending: new Set(), now, read: () => {} }} />);
	await waitFor(() => assert.match(text("[data-usage-agent=codex]"), /Run codex login/));
	assert.match(text("[data-usage-limit=session]"), /resets in 2h/);
	assert.match(text('[data-usage-limit="weekly:Fable"]'), /100% left/);
	assert.doesNotMatch(text('[data-usage-limit="weekly:Fable"]'), /resets/);
	assert.ok(document.querySelector("[data-usage-agent=antigravity]") === null);
});

it("reads anew when asked", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["things"] });
	page.render(<Page />);
	const button = await page.screen.findByRole("button", { name: /8% left/ });
	await page.loaded();
	assert.equal(asked(page).filter(({ maxAge }) => maxAge === 0).length, 0);
	await page.user.click(button);
	await waitFor(() => assert.equal(asked(page).filter(({ maxAge }) => maxAge === 0).length, 3));
	await page.loaded();
});

it("shows nothing to a reader who is not the owner", async () => {
	const page = await componentPage({ as: "admin", builtIns: ["things"] });
	page.render(<Page />);
	await page.loaded();
	await page.screen.findByText("nothing");
	assert.deepEqual(asked(page), []);
});

it("speaks Spanish, and says the day and time a limit starts over", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["chrome", "preferences", "things"], language: "es" });
	page.render(<Page />);
	await page.screen.findByRole("button", { name: "Límites de uso: Claude Code, Sesión, queda el 8%" });
	const reset = document.querySelector('[data-usage-limit="session"] [title]');
	assert.match(reset?.getAttribute("title") ?? "", /\d:\d\d/);
});
