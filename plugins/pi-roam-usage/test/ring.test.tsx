// The ring and the choice of its agent, in a page of a real browser on a server whose CLIs are stand-ins.
// roam-test: server test/usage-clis.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { AgentUsage } from "../contract.ts";
import { UsageRing } from "../ring.tsx";
import { UsageInFoot } from "../usage-button.tsx";
import { UsagePanel } from "../usage-panel.tsx";

const OPEN = { kind: "sidebar", collapsed: false } as const;
const ring = () => document.querySelector<HTMLElement>("[data-usage-ring]");
const left = () => document.querySelector("[data-usage-left]")?.getAttribute("data-usage-left") ?? null;

it("shows Claude Code at first, then the agent chosen in the panel, also the next time", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["things", "preferences"] });
	page.render(<UsageInFoot frame={OPEN} />);
	const claude = await page.screen.findByRole("button", { name: "Usage limits: Claude Code, Session, 8% left" });
	assert.deepEqual([ring()?.dataset.tone, left()], ["negative", "8"]);
	assert.ok(document.querySelector("[data-usage-other]") === null, "no other agent is nearly out");
	await page.loaded();
	assert.equal(claude.textContent, "8%");
	claude.focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-usage-panel]") !== null));
	await page.loaded();
	const pick = (agent: string) => document.querySelector<HTMLElement>(`[data-usage-show=${agent}]`);
	assert.deepEqual(
		[pick("claude")?.textContent, pick("antigravity")?.textContent],
		["On the ring", "Put on the ring"],
	);
	assert.match(document.querySelector("[data-usage-panel]")?.textContent ?? "", /read just now/);
	const antigravity = pick("antigravity") as HTMLElement;
	await page.user.click(antigravity);
	const label = "Usage limits: Antigravity, Gemini · Weekly, 38% left. Claude Code: 8% left";
	await waitFor(() => assert.equal(ring()?.getAttribute("aria-label"), label));
	assert.deepEqual([ring()?.dataset.tone, left()], ["neutral", "38"]);
	assert.ok(document.querySelector("[data-usage-other]") !== null, "Claude Code is nearly out");
	await waitFor(() => assert.equal(antigravity.getAttribute("aria-pressed"), "true"));
	assert.ok(document.activeElement === antigravity, "the press keeps the focus where it was");
	assert.equal(pick("claude")?.getAttribute("aria-pressed"), "false");
	await page.loaded();
	page.render(null);
	page.render(<UsageInFoot frame={OPEN} />);
	await waitFor(() => assert.equal(ring()?.getAttribute("aria-label"), label));
	await page.loaded();
});

it("is plain for an agent with nothing known, and the panel says why", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["things", "preferences"] });
	const none = (kind: "signed-out" | "not-installed"): AgentUsage[] => [
		{ agent: "claude", windows: [], problem: { kind, detail: "" } },
		{ agent: "codex", windows: [{ id: "s", kind: "session", used: 80 }] },
	];
	const usage = (agents: AgentUsage[]) => ({ agents, pending: new Set<never>(), now: 1, read: () => {} });
	for (const [agents, why] of [
		[none("signed-out"), /Not signed in/],
		[none("not-installed"), /isn't installed/],
		[none("signed-out").slice(1), /Reading/],
	] as const) {
		page.render(
			<>
				<UsageRing agent="claude" side="top" usage={usage(agents)} />
				<UsagePanel shown="claude" usage={usage(agents)} />
			</>,
		);
		await waitFor(() => assert.match(document.querySelector("[data-usage-agent=claude]")?.textContent ?? "", why));
		assert.deepEqual([ring()?.dataset.tone, left()], ["unknown", null]);
		assert.equal(ring()?.getAttribute("aria-label"), "Usage limits: Claude Code, not known");
	}
});
