// Antigravity's models as Pi's: what `agy acp` offers the account, read without asking a model anything.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Model } from "@earendil-works/pi-roam/v1/worker";
import { ANTIGRAVITY_API, ANTIGRAVITY_PROVIDER } from "../contract.ts";
import { AcpProcess, asList, asText, initialize, type Json } from "./acp.ts";

/** A model as `agy acp` offers it: `levels` its thinking levels (none: it takes none). */
export type OfferedModel = {
	readonly id: string;
	readonly name: string;
	readonly contextWindow: number;
	readonly levels: string[];
};

/** The context window of a model whose session tells none. */
const CONTEXT_WINDOW = 200_000;
/** `agy` tells no output limit: what every model it offers takes. */
const MAX_TOKENS = 64_000;
/** Pi's thinking levels. */
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** The values of the option in category `category`, groups flattened; none when it isn't offered. */
export function optionOf(options: unknown, category: string) {
	const found = asList(options).find((one) => one.category === category);
	if (found === undefined) return undefined;
	const values = asList(found.options)
		.flatMap((one) => (Array.isArray(one.options) ? asList(one.options) : [one]))
		.map(({ value, name }) => ({ value: asText(value), name: asText(name) || asText(value) }));
	return { id: asText(found.id), value: asText(found.currentValue), values };
}

/** The account's models: a session with no prompt, each model chosen once for its window and thinking levels. */
export async function offeredModels(signal?: AbortSignal): Promise<OfferedModel[]> {
	const cwd = await mkdtemp(join(tmpdir(), "pi-antigravity-models-"));
	let window = 0;
	const agy = new AcpProcess(cwd, {
		update: (update) => {
			if (update.sessionUpdate === "usage_update" && typeof update.size === "number") window = update.size;
		},
		permission: async () => undefined,
		exited: () => {},
	});
	const stop = () => agy.close();
	signal?.addEventListener("abort", stop, { once: true });
	const timeout = setTimeout(stop, 60_000);
	try {
		await initialize(agy);
		const { sessionId, configOptions } = await agy.request("session/new", { cwd, mcpServers: [] });
		const model = optionOf(configOptions, "model");
		const offered: OfferedModel[] = [];
		for (const { value, name } of model?.values ?? []) {
			const chosen: Json = await agy.request("session/set_config_option", { sessionId, configId: model?.id, value });
			// The window is told after the answer, and only when it changed.
			await new Promise((resolve) => setTimeout(resolve, 50));
			const levels = optionOf(chosen.configOptions, "thought_level")?.values.map((one) => one.value) ?? [];
			offered.push({ id: value, name, contextWindow: window || CONTEXT_WINDOW, levels });
		}
		return offered;
	} finally {
		clearTimeout(timeout);
		signal?.removeEventListener("abort", stop);
		agy.close();
		await rm(cwd, { recursive: true, force: true }).catch(() => {});
	}
}

/** An offered model as pi-ai defines one. It has no price: it counts against the Google plan's quota. */
export function modelOf({ id, name, contextWindow, levels }: OfferedModel): Model<typeof ANTIGRAVITY_API> {
	return {
		id,
		name: `${name} (Antigravity)`,
		api: ANTIGRAVITY_API,
		provider: ANTIGRAVITY_PROVIDER,
		baseUrl: "process://agy",
		reasoning: levels.length > 0,
		// `null`: a level it doesn't take.
		thinkingLevelMap: Object.fromEntries(LEVELS.map((level) => [level, levels.includes(level) ? level : null])),
		input: ["text", "image"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow,
		maxTokens: MAX_TOKENS,
	};
}
