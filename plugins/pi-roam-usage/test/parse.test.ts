// Each CLI's answer, in the shape it had when this was written (Claude Code 2.1.358, Codex 0.179.0, agy 1.6.3).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { leftOf, tightest } from "../limits.ts";
import { antigravityLimits, claudeLimits, codexLimits } from "../parse.ts";

const RESET = "2026-12-29T06:00:00+00:00";
const AT = Date.parse(RESET);

describe("Claude Code", () => {
	const answer = (more: object = {}) => ({
		subscription_type: "max",
		rate_limits_available: true,
		rate_limits: {
			five_hour: { utilization: 24, resets_at: RESET },
			seven_day: { utilization: 23, resets_at: RESET },
			seven_day_opus: null,
			model_scoped: [{ display_name: "Fable", utilization: 5, resets_at: RESET }],
			extra_usage: { is_enabled: false, monthly_limit: 9000, used_credits: 0 },
			...more,
		},
	});

	it("reads the session, the week and each model's own week", () => {
		assert.deepEqual(claudeLimits(answer()), {
			plan: "max",
			windows: [
				{ id: "session", kind: "session", used: 24, resetsAt: AT },
				{ id: "weekly", kind: "weekly", used: 23, resetsAt: AT },
				{ id: "weekly:Fable", kind: "weekly", scope: "Fable", used: 5, resetsAt: AT },
			],
		});
	});

	it("shows usage credits only while they are on and capped", () => {
		const credits = (extra_usage: object) => claudeLimits(answer({ extra_usage }))?.windows.at(-1);
		assert.deepEqual(credits({ is_enabled: true, monthly_limit: 9000, used_credits: 4500 }), {
			id: "credits",
			kind: "monthly",
			scope: "Usage credits",
			used: 50,
		});
		assert.equal(credits({ is_enabled: true, monthly_limit: null, used_credits: 10 })?.id, "weekly:Fable");
	});

	it("has none for an API key", () => {
		assert.equal(claudeLimits({ rate_limits_available: false, rate_limits: null }), undefined);
	});
});

describe("Codex", () => {
	const window = (usedPercent: number, windowDurationMins: number | null) => ({
		usedPercent,
		windowDurationMins,
		resetsAt: AT / 1000,
	});

	it("reads the plan's own limits, not a single model's", () => {
		const codex = { planType: "plus", primary: window(12, 300), secondary: window(40, 10080) };
		const answer = { rateLimits: { primary: window(99, 300) }, rateLimitsByLimitId: { codex, codex_other: {} } };
		assert.deepEqual(codexLimits(answer), {
			plan: "plus",
			windows: [
				{ id: "primary", kind: "session", used: 12, resetsAt: AT },
				{ id: "secondary", kind: "weekly", used: 40, resetsAt: AT },
			],
		});
	});

	it("names a window by how long it runs", () => {
		const kinds = (primary: object, secondary: object | null) =>
			codexLimits({ rateLimits: { primary, secondary } }).windows.map(({ kind }) => kind);
		assert.deepEqual(kinds(window(1, 43200), null), ["monthly"]);
		assert.deepEqual(kinds(window(1, null), window(1, null)), ["session", "weekly"]);
	});
});

describe("Antigravity", () => {
	it("reads each family's session, then its week, as used", () => {
		const groups = [
			{
				name: "Gemini Models",
				buckets: [
					{ id: "gemini-weekly", window: "weekly", remaining_fraction: 0.25, reset_time: RESET },
					{ id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
				],
			},
			{ name: "Claude and GPT models", buckets: [{ id: "3p-5h", window: "5h", remaining_fraction: 1 }] },
		];
		assert.deepEqual(antigravityLimits({ status: "SUCCESS", command: { name: "usage", data: { groups } } }), {
			windows: [
				{ id: "gemini-5h", kind: "session", scope: "Gemini", used: 0 },
				{ id: "gemini-weekly", kind: "weekly", scope: "Gemini", used: 75, resetsAt: AT },
				{ id: "3p-5h", kind: "session", scope: "Claude and GPT", used: 0 },
			],
		});
	});

	it("says what is left as the CLI does", () => {
		for (let left = 0; left <= 100; left++) {
			const groups = [{ name: "Gemini", buckets: [{ id: "a", window: "5h", remaining_fraction: left / 100 }] }];
			const answer = antigravityLimits({ status: "SUCCESS", command: { data: { groups } } });
			assert.equal(leftOf(answer!.windows[0]!), left);
		}
	});

	it("is no answer without a success", () => {
		assert.equal(antigravityLimits({ status: "ERROR" }), undefined);
		assert.equal(antigravityLimits(undefined), undefined);
	});
});

it("names the limit that runs out first, not one that started over since it was read", () => {
	const usage = (agent: "claude" | "codex", used: number, resetsAt?: number) => ({
		agent,
		windows: [{ id: "session", kind: "session" as const, used, ...(resetsAt === undefined ? {} : { resetsAt }) }],
	});
	const usages = [usage("claude", 95, 1000), usage("codex", 40)];
	assert.equal(tightest(usages, 999)?.usage.agent, "claude");
	assert.equal(tightest(usages, 1000)?.usage.agent, "codex");
});
