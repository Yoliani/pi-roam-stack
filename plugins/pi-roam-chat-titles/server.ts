// The settings on the server, the models a person can pick, and the names a session's worker renames through.
// A name is read and then written: Pi has no rename that checks the name it replaces, so a rename that lands between the
// two, within milliseconds, is replaced. Pi's own naming from the first message is the same.

import {
	allow,
	type Context,
	constant,
	defineFacet,
	deny,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, Gives, givesTo, NEW_AGENTS, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CODEX_KIND, DEFAULT_MODEL, HARNESS_KIND } from "./choose.ts";
import { DEFAULTS, TitleDesk, TitleNames, TitleSettings, Titles, TitlesKind } from "./contract.ts";
import { titlesPlugin } from "./plugin.ts";

const Settings = titlesPlugin.thingValue(TitlesKind, "settings", {
	version: 1,
	schema: TitleSettings,
	empty: DEFAULTS,
});

/** How long Pi has to name a session from its first message before the name counts as someone's own. */
const NAMED_MS = 10_000;

export default defineFacet((host) => {
	thingServer(host, TitlesKind, {
		values: [Settings],
		implement: ({ thing, workspace, caller, self }) => {
			const settings = Settings.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			const own = caller.kind === "agent";
			const answers = givesTo(self, workspace, own ? { kind: "agent", session: sessionOf(workspace) } : NEW_AGENTS);
			const change = async (part: Partial<TitleSettings>, ctx: Parameters<typeof settings.update>[1]) => {
				let written = settings.value.value;
				await settings.update((now) => {
					written = { ...now, ...part };
					return written;
				}, ctx);
				return written;
			};
			return {
				settings: () => settings.value,
				models: async (_args, context) => {
					const kindOf = (provider: ProviderRows["provider"]) => answers.value[provider]?.kind;
					// Neither can be asked beside a chat: a compatible endpoint's request needs what Pi gives no plugin, and
					// a harness's starts an agent run.
					const rows = (
						await runtime.value.host.root((ctx) => rowsAt(workspace, own ? "own" : "new", ctx), context)
					).filter(
						({ provider }) => kindOf(provider) !== CompatibleKind.name && kindOf(provider) !== HARNESS_KIND,
					);
					const codex = rows.findLast(({ provider }) => kindOf(provider) === CODEX_KIND);
					const small = codex?.models.find(({ model }) => model === DEFAULT_MODEL);
					return {
						rows,
						preferred:
							codex === undefined || small === undefined
								? null
								: {
										provider: codex.provider,
										model: small.model,
										name: small.name,
										providerName: codex.providerName,
									},
					};
				},
				setOn: ({ on }, ctx) => change({ on }, ctx),
				setModel: ({ model }, ctx) => change({ model }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Settings.start(thing, input, ctx);
		},
	});

	host.serve(
		TitleNames,
		({ session }, _principal, _granted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				carries: ({ name }, ctx) =>
					named(runtime.value.host, session, ctx, async (own, server) => {
						const limit = AbortSignal.timeout(NAMED_MS);
						try {
							await until(own.info, (info) => info.name === name, withAbortSignal(limit, server));
							return true;
						} catch (error) {
							if (!limit.aborted) throw error;
							return false;
						}
					}),
				rename: ({ from, to }, ctx) =>
					named(runtime.value.host, session, ctx, async (own, server) => {
						if (own.info.value.name !== from) return false;
						await withTicks(own, "rename")!.setName({ name: to }, server);
						return true;
					}),
			};
		},
		{
			admit: ({ session }, principal: PiRoamPrincipal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("chat titles: a session's own worker only"),
				),
		},
	);

	host.serve(
		TitleDesk,
		(_params, principal, _granted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				write: ({ session }, ctx) =>
					named(runtime.value.host, session, ctx, async (own, server) => {
						// What the person's role gives here now, as Pi's own server acts check it.
						const given = await server.get(Gives, { workspace: session, callerKey: callerKey(principal) });
						if (given.answers.value[session]?.ticks.includes("rename") !== true)
							return { none: "right" as const };
						const written = await (await server.get(Titles, { session })).write({}, server);
						if ("title" in written) await withTicks(own, "rename")!.setName({ name: written.title }, server);
						return written;
					}),
			};
		},
		{
			admit: (_params, principal: PiRoamPrincipal) =>
				constant(principal.kind === "person" ? allow({}) : deny("chat titles: for people")),
		},
	);
});

type ServerHost = ServerRuntime["host"];
type ServerCtx = Parameters<Parameters<ServerHost["root"]>[0]>[0];

/** Runs `act` on session `session`'s workspace, as the server (let in everywhere with every tick). */
function named<T>(
	host: ServerHost,
	session: SessionId,
	context: Context,
	act: (own: Reference<typeof Workspace>, server: ServerCtx) => Promise<T>,
): Promise<T> {
	return host.root(async (server) => {
		const own = await server.get(Workspace, { workspace: session });
		try {
			return await act(own, server);
		} finally {
			own.release();
		}
	}, context);
}

/** The chat models of the providers `agents` in `workspace` may use, the nearest provider last. */
async function rowsAt(workspace: WorkspaceId, agents: "own" | "new", ctx: ServerCtx): Promise<readonly ProviderRows[]> {
	const list = await ctx.get(SessionModels, { workspace, agents });
	await until(list.complete, (complete) => complete, ctx);
	return list.list!({}, ctx);
}
