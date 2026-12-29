#!/usr/bin/env node
// A stand-in for the command that lists a harness's models (`fake-list.mjs <harness>`), in the shape the real ones printed on
// 2026-12-28 (Claude Code 2.1.358, Codex 0.180.0, OpenCode 2.5.1, Antigravity 1.6.4, Devin 3000.18.13), with made-up models,
// prices and account. FAKE_LISTS names a folder: each call adds a line to its `asked`; a file `fails` or `slow` there makes
// it fail, or wait until that file is gone; `more` adds a model; with `plan`, Devin says which two of its models the plan has.
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const [, , harness] = process.argv;
const at = (name) => join(process.env.FAKE_LISTS ?? "/nowhere", name);
if (process.env.FAKE_LISTS) appendFileSync(at("asked"), `${harness}\n`);
while (existsSync(at("slow"))) await new Promise((resolve) => setTimeout(resolve, 20));
if (existsSync(at("fails"))) {
	console.error("not logged in");
	process.exit(1);
}
const isMore = existsSync(at("more"));
const efforts = (...all) => all.map((effort) => ({ effort, description: `${effort} reasoning` }));
const codex = (slug, display_name, levels, more = {}) => ({
	slug,
	display_name,
	description: "A model.",
	default_reasoning_level: "low",
	supported_reasoning_levels: efforts(...levels),
	visibility: "list",
	additional_speed_tiers: [],
	service_tiers: [],
	context_window: 272_000,
	base_instructions: "You are a stand-in.",
	...more,
});
const fast = { service_tiers: [{ id: "priority", name: "Fast", description: "2x speed, increased usage" }] };
const claude = (value, displayName, more = {}) => ({
	value,
	resolvedModel: `claude-${value}`,
	displayName,
	description: "For everyday tasks",
	supportsEffort: true,
	supportedEffortLevels: ["low", "medium", "high", "max"],
	...more,
});
const opencode = (providerID, id, name, variants) => ({
	id,
	providerID,
	name,
	variants: variants.map((one) => ({ id: one, settings: {} })),
	enabled: true,
	status: "active",
	limit: { context: 128_000, output: 8_000 },
});
const devin = (family_label, slug, variants) => ({
	family_label,
	family_uid: slug,
	slug,
	aliases: [],
	variants: variants.map(([model_uid, label, price]) => ({
		model_uid,
		label,
		...(existsSync(at("plan")) &&
			["swe-2-flash-medium", "swe-1-6-slow"].includes(model_uid) && {
				max_context_tokens: 200_000,
				cost_tier: "Low cost",
			}),
		cost_summary: `$1 / 1M Input · $0.1 / 1M Cached input · $${price} / 1M Output`,
		is_new: false,
		is_beta: false,
	})),
});
const json = (value) => console.log(JSON.stringify(value));

switch (harness) {
	case "claude-code":
		json({ type: "system", subtype: "status" });
		json({
			type: "control_response",
			response: {
				subtype: "success",
				request_id: "models",
				response: {
					commands: [],
					models: [
						claude("default", "Default (recommended)"),
						claude("big", "Big 5"),
						claude("quick", "Quick 5", { supportsFastMode: true }),
						claude("small", "Small 4", { supportsEffort: false, supportedEffortLevels: undefined }),
					],
					account: { email: "nobody@example.com", subscriptionType: "made up" },
				},
			},
		});
		break;
	case "codex":
		json({
			models: [
				codex("big", "Big-6", ["low", "medium", "high", "ultra", "persistent"], fast),
				codex("small", "Small-6", []),
				codex("inner", "Inner", ["low"], { visibility: "hide" }),
				...(isMore ? [codex("newest", "Newest-7", ["high"])] : []),
			],
		});
		break;
	case "opencode":
		json({
			location: { directory: "/work" },
			data: [
				opencode("maker", "big", "Big", ["none", "low", "high"]),
				opencode("maker", "group/thinker", "Thinker", ["none", "thinking"]),
				{ ...opencode("maker", "off", "Off", []), enabled: false },
			],
		});
		break;
	case "antigravity":
		console.log(
			["high", "medium", "low"]
				.map((one) => `star-4-${one}\tStar 4 (${one[0].toUpperCase()}${one.slice(1)})`)
				.join("\n"),
		);
		console.log("conductor\tConductor (Star)");
		break;
	case "devin":
		json({
			families: [
				devin("GPT-9", "gpt-9", [
					["gpt-9-none", "GPT-9 No Thinking", 10],
					["gpt-9-low", "GPT-9 Low Thinking", 10],
					["gpt-9-high", "GPT-9 High Thinking", 10],
					["gpt-9-high-priority", "GPT-9 High Thinking Fast", 20],
				]),
				devin("SWE-2 Flash", "swe-2-flash", [["swe-2-flash-medium", "SWE-2 Flash Medium", 2]]),
				devin("SWE-1.6 Slow", "swe-1.6-slow", [["swe-1-6-slow", "SWE-1.6 Slow", 2]]),
				devin("Fusion", "fusion", [
					["fusion-gpt-9-low-sidekick-small-1-medium", "Fusion (GPT-9 Low Thinking + Small 1 Medium)", 10],
					["fusion-gpt-9-high-sidekick-small-1-medium", "Fusion (GPT-9 High Thinking + Small 1 Medium)", 10],
				]),
			],
		});
		break;
}
