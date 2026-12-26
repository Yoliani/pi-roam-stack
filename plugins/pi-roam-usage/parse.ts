// What each CLI's answer says of its limits: pure, so every shape is tested without a CLI. The answers are other
// programs' and change with their releases, so each field is checked and one not understood is left out.

import type { LimitWindow } from "./contract.ts";

/** An agent's limits as its CLI just reported them. */
export type Limits = { readonly plan?: string | undefined; readonly windows: LimitWindow[] };

type Json = { readonly [key: string]: unknown };

const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const objectOf = (value: unknown): Json => (isObject(value) ? value : {});
const listOf = (value: unknown): readonly Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const textOf = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
const numberOf = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isFinite(value) ? value : undefined;

function limit(
	id: string,
	kind: LimitWindow["kind"],
	used: number,
	{ scope, resetsAt }: { readonly scope?: string | undefined; readonly resetsAt?: number | undefined },
): LimitWindow {
	return {
		id,
		kind,
		// Without the last digits a fraction's arithmetic adds: 1 - 0.71 is a little over 0.29, which would round up.
		used: Math.min(100, Math.max(0, Math.round(used * 1e6) / 1e6)),
		...(scope === undefined ? {} : { scope }),
		// The Unix epoch, or less: no time at all.
		...(resetsAt === undefined || !(resetsAt > 0) ? {} : { resetsAt: Math.round(resetsAt) }),
	};
}

const timeOf = (value: unknown): number | undefined =>
	typeof value === "string" ? numberOf(Date.parse(value)) : undefined;

/** Claude Code's answer to the `get_usage` control request; `undefined`: this sign-in has no plan limits. */
export function claudeLimits(answer: unknown): Limits | undefined {
	const { rate_limits_available, rate_limits, subscription_type } = objectOf(answer);
	if (rate_limits_available !== true || !isObject(rate_limits)) return undefined;
	const windows: LimitWindow[] = [];
	const add = (id: string, kind: LimitWindow["kind"], from: Json, scope?: string) => {
		const used = numberOf(from.utilization);
		if (used !== undefined) windows.push(limit(id, kind, used, { scope, resetsAt: timeOf(from.resets_at) }));
	};
	add("session", "session", objectOf(rate_limits.five_hour));
	add("weekly", "weekly", objectOf(rate_limits.seven_day));
	for (const model of listOf(rate_limits.model_scoped)) {
		const name = textOf(model.display_name);
		if (name !== undefined) add(`weekly:${name}`, "weekly", model, name);
	}
	// Pay-as-you-go credits beyond the plan, while they are on and capped.
	const extra = objectOf(rate_limits.extra_usage);
	const cap = numberOf(extra.monthly_limit);
	const spent = numberOf(extra.used_credits);
	if (extra.is_enabled === true && cap !== undefined && cap > 0 && spent !== undefined) {
		windows.push(limit("credits", "monthly", (spent / cap) * 100, { scope: "Usage credits" }));
	}
	return { plan: textOf(subscription_type), windows };
}

const DAY_MINUTES = 24 * 60;

/** Codex's answer to `account/rateLimits/read`. */
export function codexLimits(answer: unknown): Limits {
	const { rateLimits, rateLimitsByLimitId } = objectOf(answer);
	// Limits of single models come under ids of their own; the plan's is `codex`.
	const main = objectOf(objectOf(rateLimitsByLimitId).codex ?? rateLimits);
	const plan = textOf(main.planType);
	const windows: LimitWindow[] = [];
	for (const id of ["primary", "secondary"] as const) {
		const from = objectOf(main[id]);
		const used = numberOf(from.usedPercent);
		if (used === undefined) continue;
		const seconds = numberOf(from.resetsAt);
		// Older CLIs don't say how long a window is: their first is 5 hours, their second a week.
		const minutes = numberOf(from.windowDurationMins) ?? (id === "primary" ? 300 : 7 * DAY_MINUTES);
		const kind = minutes >= 28 * DAY_MINUTES ? "monthly" : minutes >= 7 * DAY_MINUTES ? "weekly" : "session";
		windows.push(limit(id, kind, used, { resetsAt: seconds === undefined ? undefined : seconds * 1000 }));
	}
	return { plan, windows };
}

const ANTIGRAVITY_KINDS: Readonly<Record<string, LimitWindow["kind"]>> = { "5h": "session", weekly: "weekly" };

/** What `agy usage --json` prints; `undefined`: not an answer. */
export function antigravityLimits(answer: unknown): Limits | undefined {
	const { status, command } = objectOf(answer);
	if (status !== "SUCCESS") return undefined;
	const windows: LimitWindow[] = [];
	for (const group of listOf(objectOf(objectOf(command).data).groups)) {
		const family = textOf(group.name)?.replace(/\s+models$/i, "");
		for (const bucket of listOf(group.buckets)) {
			const id = textOf(bucket.id);
			const left = numberOf(bucket.remaining_fraction);
			if (id === undefined || left === undefined) continue;
			const kind = ANTIGRAVITY_KINDS[String(bucket.window)] ?? "other";
			const scope = kind === "other" ? [family, textOf(bucket.name)].filter(Boolean).join(" ") || id : family;
			windows.push(limit(id, kind, (1 - left) * 100, { scope, resetsAt: timeOf(bucket.reset_time) }));
		}
	}
	// The session's limit first, as the other agents have it; the families keep their order.
	const order = ["session", "weekly", "monthly", "other"];
	const families = [...new Set(windows.map(({ scope }) => scope))];
	windows.sort(
		(a, b) => families.indexOf(a.scope) - families.indexOf(b.scope) || order.indexOf(a.kind) - order.indexOf(b.kind),
	);
	return { windows };
}
