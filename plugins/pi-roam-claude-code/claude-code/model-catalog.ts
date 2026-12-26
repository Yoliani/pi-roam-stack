// The shipped fallback catalog, and how Claude Code's discovered models become pi-ai's model definitions: the account's
// models as the CLI lists them (their names, their effort levels, whether they report adaptive thinking), with no
// per-token price (Claude Code bills the subscription's quota) and each thinking capability as Claude Code reports it.
// Context window and output-token limits come from Pi's built-in Anthropic catalog when the model is known there (Claude
// Code's own descriptions no longer carry the "1M context" note), with a fallback for newer models it doesn't list yet.
import type { Model } from "@earendil-works/pi-roam/v1/worker";
import { CLAUDE_CODE_API, CLAUDE_CODE_PROVIDER } from "../contract.ts";

export const PROVIDER_ID = CLAUDE_CODE_PROVIDER;
export const API_ID = CLAUDE_CODE_API;

/** A definition also carries what only the server read of Claude Code: a session's worker is another process. */
export type ClaudeCodeModel = Model<typeof API_ID> & {
	readonly claudeCode?: { readonly route: string; readonly adaptiveThinking: boolean };
};

export interface DiscoveredClaudeModel {
	value: string;
	resolvedModel?: string;
	displayName: string;
	description: string;
	supportsEffort?: boolean;
	supportedEffortLevels?: Array<"low" | "medium" | "high" | "xhigh" | "max">;
	supportsAdaptiveThinking?: boolean;
	supportsFastMode?: boolean;
	supportsAutoMode?: boolean;
}

const NATIVE_ROUTE_BY_ID = new Map<string, string>();
const NATIVE_TOOL_CHANGES_BY_ID = new Map<string, boolean>();
const ADAPTIVE_THINKING_BY_ID = new Map<string, boolean>();
const DISABLED_THINKING_BY_ID = new Map<string, boolean>();

/** What of a built-in Anthropic model the definitions need: its context window and output-token limit. */
export interface BuiltinAnthropicModel {
	readonly id: string;
	readonly contextWindow: number;
	readonly maxTokens: number;
}

/** Pi's built-in Anthropic catalog, by model id: the limits known models are given. */
const BUILTIN_ANTHROPIC_BY_ID = new Map<string, BuiltinAnthropicModel>();

/**
 * Records Pi's built-in Anthropic catalog (the `anthropic` provider's `getModels()`): each known model's context
 * window and output-token limit. Called once when a facet starts, before models are read or listed.
 */
export function setBuiltinAnthropicModels(models: readonly BuiltinAnthropicModel[]): void {
	BUILTIN_ANTHROPIC_BY_ID.clear();
	for (const model of models) BUILTIN_ANTHROPIC_BY_ID.set(model.id, model);
}

/** The fallback catalog: the selectable models Claude Code answers before discovery (or when it can't run). */
export const FALLBACK_DISCOVERY: DiscoveredClaudeModel[] = [
	{
		value: "default",
		resolvedModel: "claude-opus-5-6",
		displayName: "Default (recommended)",
		description: "Opus 5.6 · For complex work and everyday tasks",
		supportsEffort: true,
		supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
		supportsAdaptiveThinking: true,
		supportsFastMode: true,
		supportsAutoMode: true,
	},
	{
		value: "opus",
		resolvedModel: "claude-opus-5-6",
		displayName: "Opus 5.6",
		description: "For complex work and everyday tasks",
		supportsEffort: true,
		supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
		supportsAdaptiveThinking: true,
		supportsFastMode: true,
		supportsAutoMode: true,
	},
	{
		value: "fable",
		resolvedModel: "claude-fable-5-2",
		displayName: "Fable 5.2",
		description: "For your toughest challenges",
		supportsEffort: true,
		supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
		supportsAdaptiveThinking: true,
		supportsFastMode: true,
		supportsAutoMode: true,
	},
	{
		value: "sonnet",
		resolvedModel: "claude-sonnet-5-6",
		displayName: "Sonnet 5.6",
		description: "Most efficient for simpler tasks",
		supportsEffort: true,
		supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
		supportsAdaptiveThinking: true,
		supportsAutoMode: true,
	},
	{
		value: "haiku",
		resolvedModel: "claude-haiku-5-5",
		displayName: "Haiku 5.5",
		description: "Fastest for quick answers",
		supportsEffort: true,
		supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
		supportsAdaptiveThinking: true,
		supportsAutoMode: true,
	},
];

const ALIASES: Record<string, string> = {
	sonnet: "claude-sonnet-5-6",
	haiku: "claude-haiku-5-5",
	"claude-haiku-4-5": "claude-haiku-4-5-20251001",
	opus: "claude-opus-5-6",
	fable: "claude-fable-5-2",
};

function withoutContextSuffix(model: string): string {
	return model.replace(/\[1m\]$/u, "");
}

function canonicalModelId(info: DiscoveredClaudeModel): string {
	if (info.value === "default") return "default";
	return withoutContextSuffix(info.resolvedModel || ALIASES[withoutContextSuffix(info.value)] || info.value);
}

/** Whether this catalog row is an explicit 1M-context route: the `[1m]` suffix, or the old "1M context" note. */
function explicitContextWindow(info: DiscoveredClaudeModel): number | undefined {
	if (info.value.endsWith("[1m]") || info.resolvedModel?.endsWith("[1m]") === true) return 1_000_000;
	return /\b1M context\b/iu.test(info.description) ? 1_000_000 : undefined;
}

/** A catalog row's context window and output-token limit: Pi's built-in Anthropic catalog, else the row's own facts. */
function modelLimits(info: DiscoveredClaudeModel, id: string): { contextWindow: number; maxTokens: number } {
	const explicit = explicitContextWindow(info);
	const builtinId = id === "default" ? withoutContextSuffix(info.resolvedModel ?? "") : id;
	const builtin = BUILTIN_ANTHROPIC_BY_ID.get(builtinId);
	if (builtin !== undefined) {
		return { contextWindow: explicit ?? builtin.contextWindow, maxTokens: builtin.maxTokens };
	}
	// Unknown to Pi's catalog (newer models): Claude Code reports adaptive thinking only for the newer families, and
	// the older 200K models (Haiku 4.5, Opus 4.5) don't report it. Those newer models all take 1M context / 128K out.
	const modern = info.supportsAdaptiveThinking === true;
	return {
		contextWindow: explicit ?? (modern ? 1_000_000 : 200_000),
		maxTokens: modern ? 128_000 : 64_000,
	};
}

function fallbackModel(info: DiscoveredClaudeModel, id: string): ClaudeCodeModel {
	const supported = info.supportedEffortLevels;
	const thinkingLevelMap = supported?.length
		? (Object.fromEntries(supported.map((level) => [level, level])) as ClaudeCodeModel["thinkingLevelMap"])
		: undefined;
	return {
		id,
		name: `${info.displayName} (Claude Code)`,
		api: API_ID,
		provider: PROVIDER_ID,
		baseUrl: "process://claude-code",
		reasoning: info.supportsAdaptiveThinking === true || info.supportsEffort === true,
		...(thinkingLevelMap ? { thinkingLevelMap } : {}),
		input: ["text", "image"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		...modelLimits(info, id),
	};
}

/** A Claude Code catalog row as pi-ai's model definition, recording the route and thinking facts it reported. */
export function modelFromDiscovery(info: DiscoveredClaudeModel): ClaudeCodeModel {
	const claudeCode = { route: info.value, adaptiveThinking: info.supportsAdaptiveThinking === true };
	const model = { ...fallbackModel(info, canonicalModelId(info)), claudeCode };
	learnModel(model);
	return model;
}

/** Takes the route and thinking facts a definition carries, for the requests to its model. */
export function learnModel({ id, claudeCode }: { readonly id: string } & Pick<ClaudeCodeModel, "claudeCode">): void {
	if (claudeCode === undefined) return;
	NATIVE_ROUTE_BY_ID.set(id, claudeCode.route);
	ADAPTIVE_THINKING_BY_ID.set(id, claudeCode.adaptiveThinking);
	// Adaptive models are assumed to be newer and therefore unable to disable thinking.
	DISABLED_THINKING_BY_ID.set(id, !claudeCode.adaptiveThinking);
}

/**
 * The account's catalog as model definitions, each id once: a 1M route of a model that is also listed without it keeps
 * its `[1m]` in its id.
 */
export function modelsFromDiscovery(infos: readonly DiscoveredClaudeModel[]): ClaudeCodeModel[] {
	const is1m = ({ claudeCode }: ClaudeCodeModel) => claudeCode?.route.endsWith("[1m]") === true;
	const models = infos.map(modelFromDiscovery);
	const plain = new Set(models.filter((model) => !is1m(model)).map(({ id }) => id));
	const byId = new Map<string, ClaudeCodeModel>();
	for (const model of models) {
		const id = is1m(model) && plain.has(model.id) ? `${model.id}[1m]` : model.id;
		if (!byId.has(id)) byId.set(id, { ...model, id });
	}
	return [...byId.values()];
}

/** The fallback catalog as model definitions, read after `setBuiltinAnthropicModels` when a facet has primed it. */
export function claudeCodeModels(): ClaudeCodeModel[] {
	return FALLBACK_DISCOVERY.map(modelFromDiscovery);
}

export function nativeModel(model: string): string {
	const direct = NATIVE_ROUTE_BY_ID.get(model);
	if (direct) return direct;
	if (model === "default") return model;
	const canonical = canonicalRoute(model);
	return model.endsWith("[1m]") ? `${canonical}[1m]` : canonical;
}

function canonicalRoute(model: string): string {
	const withoutSuffix = withoutContextSuffix(model);
	return ALIASES[withoutSuffix] ?? withoutSuffix;
}

/** Whether Claude Code reports adaptive thinking for this model. Unknown models are assumed to support it. */
export function supportsAdaptiveThinking(model: string): boolean {
	const canonical = canonicalRoute(model);
	return ADAPTIVE_THINKING_BY_ID.get(model) ?? ADAPTIVE_THINKING_BY_ID.get(canonical) ?? true;
}

/** Whether the API accepts `thinking: { type: "disabled" }` for this model. */
export function supportsDisabledThinking(model: string): boolean {
	const canonical = canonicalRoute(model);
	const known = DISABLED_THINKING_BY_ID.get(model) ?? DISABLED_THINKING_BY_ID.get(canonical);
	return known ?? !supportsAdaptiveThinking(model);
}

/** Whether Anthropic currently accepts native mid-conversation tool blocks for this route. */
export function supportsNativeToolChanges(model: string): boolean {
	const canonical = canonicalRoute(model);
	return NATIVE_TOOL_CHANGES_BY_ID.get(model) ?? NATIVE_TOOL_CHANGES_BY_ID.get(canonical) ?? false;
}

export function modelForDiscoveredRoute(route: string, label?: string): ClaudeCodeModel | undefined {
	const canonical = withoutContextSuffix(ALIASES[withoutContextSuffix(route)] ?? route);
	const known = claudeCodeModels().find((model) => model.id === canonical);
	return known ? { ...known, name: label ? `${label} (Claude Code)` : known.name } : undefined;
}
