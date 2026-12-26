// The Claude Code model provider on the server: one `ClaudeCodeProvider` thing kept in Pi (made at the plugin's start,
// under a key, so it is the same after a delete and a make again), its catalog from the Claude Code CLI (`claude auth
// status` and the account's model probe) read in the background, its model definitions for sessions' workers and
// `ModelDefinitions`, and its `authorize`: a placeholder key, since Claude Code owns the login. Like pi-claude-code's
// extension, nothing here reads, copies or stores Claude Code's credentials.

import {
	bool,
	contribute,
	defineFacet,
	epochNow,
	type JsonValue,
	type MessageData,
	method,
	nul,
	obj,
	PluginError,
	type Problem,
	reportError,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	ModelCatalog,
	ModelId,
	ModelProviderInfo,
	ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { loadProvider, makeThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ModelDefinitions,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { discoverClaudeModels, getClaudeStatus } from "./claude-code/claude-cli.ts";
import {
	type DiscoveredClaudeModel,
	FALLBACK_DISCOVERY,
	modelsFromDiscovery,
	setBuiltinAnthropicModels,
} from "./claude-code/model-catalog.ts";
import { CLAUDE_CODE_PROVIDER, ClaudeCodeProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import { claudeCodePlugin } from "./plugin.ts";

/** The code of the plugin's errors: a `Problem` in fixed words, details as Claude Code or the CLI said them. */
const CODE = claudeCodePlugin.id("problem");

/** A refusal saying `message`, with `details` (`""`: none). */
function claudeCodeError(message: MessageData, details: string): PluginError {
	const problem: Problem = { message, details };
	return new PluginError(
		CODE,
		details === ""
			? `${claudeCodePlugin.name}: ${message.key}`
			: `${claudeCodePlugin.name}: ${message.key}: ${details}`,
		problem,
	);
}

/** The key of the one `ClaudeCodeProvider` thing, in Pi: the same id after a delete and a make again. */
const PROVIDER_KEY = "claude-code";

/** The provider's name as people know it. */
const PROVIDER_NAME = "Claude Code";

/** What the plugin knows of Claude Code on this machine: `claude auth status`'s answer and the models it lists. */
const CatalogStatus = obj({
	available: bool(),
	loggedIn: bool(),
	subscription: bool(),
	plan: str(),
	detail: str(),
});

/** One catalog read (see `CatalogStatus`): the status, the models the account offers, when they were last read, and
// whether they can be listed now. */
type CatalogState = {
	readonly status: {
		readonly available: boolean;
		readonly loggedIn: boolean;
		readonly subscription: boolean;
		readonly plan: string;
		readonly detail: string;
	};
	// The models the account offers: as Claude Code discovered them (or the fallback list, or none while not signed in).
	readonly models: readonly DiscoveredClaudeModel[];
	readonly refreshedAt: ModelsRefreshedAt;
	readonly catalog: ModelCatalog;
};

/** Nothing read yet: no models, no catalog. Never changed (before the first read). */
const INITIAL: CatalogState = {
	status: { available: false, loggedIn: false, subscription: false, plan: "", detail: "" },
	models: [],
	refreshedAt: { kind: "none" },
	catalog: { kind: "listed" },
};

/**
 * The kind's catalog on the server: its status and models as last read (`claude auth status` and the account's model
 * probe, run by the CLI at the first read and at each Refresh), the models as a list's rows (`models`), each model's
 * pi-ai definition as JSON (`definition`), and a read now (`refresh`, what Refresh models calls).
 */
export const ClaudeCodeCatalog = claudeCodePlugin.local("catalog", {
	version: 1,
	params: {},
	members: {
		info: ModelProviderInfo,
		status: CatalogStatus,
		catalog: ModelCatalog,
		rows: ModelRows,
		refreshedAt: ModelsRefreshedAt,
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({}), nul()),
		/** `status` at the call: a held value may come a moment after `refresh` answered. */
		current: method(obj({}), CatalogStatus),
	},
});

/** The status and models Claude Code answers now, given the last read `previous`; refused while `signal` aborts. */
async function readCatalog(previous: CatalogState, signal?: AbortSignal): Promise<CatalogState> {
	const status = await getClaudeStatus(process.env, signal);
	// No answer is no logout: who was signed in stays so, with the models read before.
	if (status.diagnostic === true && previous.status.loggedIn)
		return {
			...previous,
			catalog: {
				kind: "failed",
				message: messages.message("discoveryFailed"),
				details: (status.detail ?? "").slice(0, 2000),
			},
		};
	const now = {
		available: status.available,
		loggedIn: status.loggedIn,
		subscription: status.subscription,
		plan: status.plan ?? "",
		detail: status.detail ?? "",
	};
	if (!status.available || !status.loggedIn) {
		// Not signed in: no models, nothing to list and nothing to refresh.
		return {
			status: now,
			models: [],
			refreshedAt: { kind: "none" },
			catalog: {
				kind: "failed",
				message: messages.message(status.available ? "notLoggedIn" : "notInstalled"),
				details: status.detail ?? "",
			},
		};
	}
	try {
		const models = await discoverClaudeModels(process.env, signal);
		return { status: now, models, refreshedAt: { kind: "refreshed", at: epochNow() }, catalog: { kind: "listed" } };
	} catch (error) {
		if (signal?.aborted) throw error;
		const text = error instanceof Error ? error.message : String(error);
		const kept = previous.models.length > 0 ? previous.models : FALLBACK_DISCOVERY;
		return {
			status: now,
			models: kept,
			// A failed read keeps the last good models and their time (or none yet).
			refreshedAt: previous.models.length > 0 ? previous.refreshedAt : { kind: "never" },
			catalog: { kind: "failed", message: messages.message("discoveryFailed"), details: text.slice(0, 2000) },
		};
	}
}

/** A failed read's words: why it failed (not installed, not logged in, or the probe failed with `details`). */
function failureOf(state: CatalogState): PluginError | undefined {
	if (state.catalog.kind !== "failed") return undefined;
	const message = !state.status.available
		? messages.message("notInstalled")
		: !state.status.loggedIn
			? messages.message("notLoggedIn")
			: messages.message("refreshFailed");
	return claudeCodeError(message, state.catalog.details);
}

/**
 * Each provider's prompt cache settings (a thing value). Warming re-sends a conversation's last request as a one-token
 * turn, and here every turn is a Claude Code turn against the plan's quota, so it starts off; retention keeps pi's
 * default.
 */
const PromptCacheValue = claudeCodePlugin.thingValue(ClaudeCodeProvider, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: { ...DEFAULT_PROMPT_CACHE, warm: false },
});

export default defineFacet((host, self) => {
	host.serve(ClaudeCodeCatalog, (_params, self) => {
		const state = self.writable<CatalogState>(INITIAL);
		/** Reads Claude Code now, stores what it answered (unless `signal` aborted meanwhile), and answers it. */
		const refreshNow = async (signal?: AbortSignal): Promise<CatalogState> => {
			const next = await readCatalog(state.value, signal);
			if (signal?.aborted !== true) state.set(next);
			return next;
		};
		self.onLive(async (ctx) => {
			try {
				// Pi's built-in Anthropic catalog gives each known model its context window and output-token limit.
				const anthropic = await loadProvider("anthropic");
				setBuiltinAnthropicModels(anthropic?.getModels() ?? []);
				await refreshNow(ctx.abortSignal);
			} catch (error) {
				if (ctx.abortSignal?.aborted !== true)
					reportError(`${claudeCodePlugin.name}: couldn't read Claude Code's status`, error, ctx);
			}
		});
		const sources = [state] as const;
		const infos = self.derive(sources, ([snap]) => modelsFromDiscovery(snap.models).map(modelInfo));
		return {
			info: self.derive(
				sources,
				([snap]): ModelProviderInfo => ({
					providerType: CLAUDE_CODE_PROVIDER,
					providerName: PROVIDER_NAME,
					method: snap.status.subscription ? "oauth" : "api_key",
					status: snap.status.loggedIn ? "signedIn" : "signInAgain",
					catalog: snap.catalog,
				}),
			),
			status: self.derive(sources, ([snap]) => snap.status),
			catalog: self.derive(sources, ([snap]) => snap.catalog),
			// Read whole: a model list shows every model of its provider.
			rows: modelRows(self, infos),
			refreshedAt: self.derive(sources, ([snap]) => snap.refreshedAt),
			definition: async ({ model }) => {
				const found = modelsFromDiscovery(state.value.models).find(({ id }) => id === model);
				return found === undefined ? null : modelDefinition(found);
			},
			current: async () => state.value.status,
			refresh: async (_args, ctx) => {
				const next = await refreshNow(ctx.abortSignal);
				const failed = failureOf(next);
				if (failed !== undefined) throw failed;
				return null;
			},
		};
	});
	thingServer(host, ClaudeCodeProvider, {
		// Device policy may restrict making one: only the plugin's server makes them.
		policy: { restrict: {} },
		values: [PromptCacheValue],
		implement: ({ thing, self }) => {
			const offered = self.get(ClaudeCodeCatalog, {});
			const promptCache = PromptCacheValue.at(self, thing);
			return {
				info: self.derive([offered.info], ([info]) => info),
				// Read whole: a model list shows every model of its provider.
				models: self.list("models", offered.rows).value,
				authorize: async (_args, ctx) => {
					// Claude Code owns the login: nothing of Pi's is sent, only its own process's credential.
					if (!offered.status.value.loggedIn) {
						// Signed in since the last look, maybe: this look says why not, too.
						await offered.refresh({}, ctx).catch(() => {});
						ctx.abortSignal?.throwIfAborted();
					}
					const status = await offered.current({}, ctx);
					if (!status.loggedIn) {
						throw claudeCodeError(
							messages.message(status.available ? "notLoggedIn" : "notInstalled"),
							status.detail,
						);
					}
					return { auth: { apiKey: "external-process" }, source: "Claude Code CLI" };
				},
				signInAgain: async () => {
					throw claudeCodeError(messages.message("signInAgain"), "");
				},
				modelsRefreshedAt: self.derive([offered.refreshedAt], ([at]) => at),
				refreshModels: (_args, ctx) => offered.refresh({}, ctx),
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
	});
	// A session's worker asks each model's definition through the kind's entry.
	self.contribute(ModelDefinitions, [
		{
			kind: ClaudeCodeProvider.name,
			definition: async (_provider, model, ctx) => {
				const catalog = await ctx.get(ClaudeCodeCatalog, {});
				const found = await catalog.definition({ model }, ctx);
				return (found ?? undefined) as JsonValue | undefined;
			},
		},
	]);
	// The one thing, in Pi (Global), at the plugin's start: the same id if a delete and a start make it again.
	contribute(host, claudeCodePlugin.id("ensure-provider"), (self) => {
		self.onLive(async (ctx) => {
			const things = await ctx.get(Things, {});
			const workspace = await things.pi({}, ctx);
			await makeThing(
				things,
				ClaudeCodeProvider,
				{
					workspace,
					name: PROVIDER_NAME,
					input: {},
					by: { kind: "plugin", plugin: claudeCodePlugin.name },
					key: PROVIDER_KEY,
				},
				ctx,
			);
		});
	});
});
