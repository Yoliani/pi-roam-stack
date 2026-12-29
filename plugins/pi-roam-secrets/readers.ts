// Other plugins' way to a key (`contract.server.ts`): each plugin that contributed gets a reader of its own, made here
// for the plugin Pi says contributed. What it asks is answered by `PluginKeys`, which checks the owner's permission at
// every call. A plugin could hold `PluginKeys` itself and give another name, as it could read the store: server code
// isn't kept apart (`docs/threat-model.md`).

import {
	type Ctx,
	contribute,
	type FacetHost,
	invalid,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	type RequestId,
	reportError,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { People, RequestOutcomeOf, raiseAsServer, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { type ReaderSeat, type SecretsReader, SecretsReaders } from "./contract.server.ts";
import { KeyName, PluginKeyRequest } from "./contract.ts";
import { secretsPlugin } from "./plugin.ts";
import { placesOf, usable } from "./reach.ts";
import { ABOUT_MAX, wrongName } from "./rules.ts";
import { KeyStore } from "./store.ts";

const Wish = {
	plugin: str({ min: 1, max: 200 }),
	name: KeyName,
	why: str({ min: 1, max: ABOUT_MAX }),
	workspace: opt(WorkspaceId),
};
type Wished = Static<ReturnType<typeof wishOf>>;
const wishOf = () => obj(Wish);

/** What a plugin asks, for `plugin`. */
const PluginKeys = secretsPlugin.local("plugin-keys", {
	version: 1,
	params: {},
	members: {
		read: method(obj(Wish), union([str(), nul()])),
		request: method(obj(Wish), oneOf("asked", "allowed", "declined")),
	},
});

/** The plugins that contributed, by the folder Pi says each runs from. */
type Seats = readonly { readonly plugin: string; readonly value: ReaderSeat }[];

type Asked = { readonly plugin: string; readonly name: string };

/** What became of each card raised for `plugin`'s wishes for `name`. */
async function outcomes(store: Reference<typeof KeyStore>, { plugin, name }: Asked, ctx: Ctx<PiRoamPrincipal>) {
	const all = [];
	for (const request of await store.cards({ plugin, name }, ctx)) {
		const { outcome } = await ctx.get(RequestOutcomeOf, { request });
		all.push({ request, kind: outcome.value.kind });
	}
	return all;
}

/** The cards of `asked` that still wait for the owner. */
export async function openCards(
	store: Reference<typeof KeyStore>,
	asked: Asked,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly RequestId[]> {
	return (await outcomes(store, asked, ctx)).filter(({ kind }) => kind === "open").map(({ request }) => request);
}

/**
 * Notes a no the owner gave on any of the plugin's cards for the key: it counts in every place. Looked for when it
 * matters, as a card can be declined without this plugin's page (the Inbox's own menu). Answers whether there was one.
 */
export async function noteNo(
	store: Reference<typeof KeyStore>,
	asked: Asked,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	const declined = (await outcomes(store, asked, ctx)).some(({ kind }) => kind === "declined");
	if (declined) await store.refuse({ plugin: asked.plugin, name: asked.name }, ctx);
	return declined;
}

export function serveReaders(host: FacetHost<PiRoamPrincipal>): void {
	/** What each composed value stands for: the value itself is empty, as any plugin can read it. */
	const seatsOf = new WeakMap<object, Seats>();
	host.serve(SecretsReaders, {
		compose: (table) => {
			const composed = Object.freeze({});
			seatsOf.set(composed, table);
			return composed;
		},
	});

	host.serve(
		PluginKeys,
		(_params, self) => {
			const store = self.get(KeyStore, {});
			const things = self.get(Things, {});
			const people = self.get(People, {});
			/** The key a wish means: the nearest of its name, whether allowed or not. */
			const meant = async ({ name, workspace }: Wished, ctx: Parameters<typeof placesOf>[1]) => {
				if (wrongName(name) !== undefined) throw invalid("args", `secrets: ${name} can't name a key`);
				const places = workspace === undefined ? [] : await placesOf(workspace, ctx);
				const named = (await store.rows({}, ctx)).filter((row) => row.name === name);
				return usable(
					named,
					places.map((place) => place.workspace),
				)[0];
			};
			return {
				read: async (wish, ctx) => {
					const row = await meant(wish, ctx);
					const { plugin, name, why, workspace } = wish;
					await store.wish({ plugin, name, why, workspace: workspace ?? "" }, ctx);
					if (row === undefined) return null;
					const value = await store.readFor({ plugin, key: row.key }, ctx);
					// The key may have been kept to other places while it was opened.
					return (await meant(wish, ctx))?.key === row.key ? value : null;
				},
				request: async (wish, ctx) => {
					const { plugin, name, why, workspace } = wish;
					const row = await meant(wish, ctx);
					if (row !== undefined && (await store.mayRead({ plugin, key: row.key }, ctx))) return "allowed";
					const kept = await store.wish({ plugin, name, why, workspace: workspace ?? "" }, ctx);
					if (kept.refused || (await noteNo(store, { plugin, name }, ctx))) return "declined";
					const { person } = await people.owner({}, ctx);
					const place = workspace ?? (await things.pi({}, ctx));
					const by = { kind: "plugin", plugin: plugin as never } as const;
					// The same ask is the same card until it is settled.
					for (
						let { ask } = kept;
						;
						{ ask } = await store.askAnew({ plugin, name, workspace: workspace ?? "" }, ctx)
					) {
						const input = { ask, plugin, name };
						const raised = await raiseAsServer(
							things,
							PluginKeyRequest,
							{ workspace: place, input, why, by, key: ask, to: [person] },
							ctx,
						);
						await store.raised({ ask, request: raised.request }, ctx);
						if (raised.status === "open") return "asked";
						if (raised.status.kind === "declined") {
							await store.refuse({ plugin, name }, ctx);
							return "declined";
						}
					}
				},
			};
		},
		{ untraced: true },
	);

	contribute(host, secretsPlugin.id("readers-given"), (self) => {
		const keys = self.get(PluginKeys, {});
		const runtime = self.registry(ServerRuntime);
		const composed = self.registry(SecretsReaders);
		const given = new Map<ReaderSeat, { live: boolean }>();
		const give = (seat: ReaderSeat, reader: SecretsReader | undefined) => {
			try {
				seat.take(reader);
			} catch (error) {
				reportError("secrets: a plugin didn't take its reader", error);
			}
		};
		const readerFor = (folder: string, seat: { readonly live: boolean }): SecretsReader => {
			/** The name of the plugin that runs from the folder now. */
			const asking = (): string => {
				const running = runtime.value.plugins.rows().applied().kinds.server;
				const name = running?.find((each) => each.plugin === folder)?.name;
				if (!seat.live || name == null) throw invalid("args", "secrets: the plugin asking doesn't run any more");
				return name;
			};
			const wished = ({ name, why, workspace }: Parameters<SecretsReader["read"]>[0]) => ({
				plugin: asking(),
				name,
				why,
				...(workspace === undefined || workspace === PI_WORKSPACE ? {} : { workspace }),
			});
			return {
				read: async (wish, context) => (await keys.read(wished(wish), context)) ?? undefined,
				request: async (wish, context) => keys.request(wished(wish), context),
			};
		};
		self.on(composed, async ({ value: now }) => {
			const seats = seatsOf.get(now) ?? [];
			for (const [seat, state] of given)
				if (!seats.some(({ value }) => value === seat)) {
					state.live = false;
					given.delete(seat);
				}
			for (const { plugin, value: seat } of seats)
				if (!given.has(seat)) {
					const state = { live: true };
					given.set(seat, state);
					give(seat, readerFor(plugin, state));
				}
		});
		self.open(
			async () => {},
			() => {
				for (const [seat, state] of given) {
					state.live = false;
					give(seat, undefined);
				}
				given.clear();
			},
		);
	});
}
