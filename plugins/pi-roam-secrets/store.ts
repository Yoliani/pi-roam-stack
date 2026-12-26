// The keys on the server: one row each with everything but the value, and Pi's vault (`Secrets`) for the values, all of
// them owned by the plugin's seeded thing. Server code only; it checks no caller. A value is encrypted before its row
// names it, and a row goes before its value does, so what a crash leaves is at most a value no row names: those are
// removed as the store starts.

import {
	arr,
	bool,
	type ColumnsOf,
	type EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	type MessageData,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	PluginError,
	queries,
	query,
	type RequestId,
	type RowOf,
	reportError,
	type Static,
	str,
	union,
	until,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SecretsToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { EVERYWHERE, KeyRow, Saved, Scope } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { tidied, wrongName, wrongValue } from "./rules.ts";

export const KeysV1 = secretsPlugin.table("keys", {
	version: 1,
	columns: {
		key: str(),
		name: str(),
		about: str(),
		scope: json(Scope, { version: 1 }),
		elsewhere: bool(),
		/** The vault's ticket for the value: of no use without the vault, and never sent to a page or a worker. */
		token: str(),
		savedAt: int<EpochMs>(),
		usedAt: int(),
	},
	key: ["key"],
	indexes: { by_name: ["name", "key"] },
});

/**
 * Version 2: each machine by itself, no longer all of them at once. A key allowed on all is on none after it, so that
 * nothing is allowed that the owner didn't say of that machine.
 */
const Keys = evolveTable(KeysV1, (t) =>
	t.add("machines", opt(json(arr(str<MachineId>()), { version: 1 }))).drop("elsewhere"),
);

/** Which plugin may read which key: a row is a permission. */
const Grants = secretsPlugin.table("plugin-grants", {
	version: 1,
	columns: { key: str(), plugin: str(), readAt: int() },
	key: ["key", "plugin"],
});

/** What plugins asked for, by name and place (`""`: none): what a key's page and a card show of it. */
export const WishesV1 = secretsPlugin.table("plugin-wishes", {
	version: 1,
	columns: {
		plugin: str(),
		name: str(),
		workspace: str<WorkspaceId | "">(),
		why: str(),
		/** Names its card. */
		ask: str(),
		/** The owner said no, or took the permission back. */
		refused: bool(),
	},
	key: ["plugin", "name", "workspace"],
});

/** Version 2: the card itself, to see what became of it and to close it. One raised before is noted at the next ask. */
const Wishes = evolveTable(WishesV1, (t) => t.add("request", opt(str<RequestId>())));

/** The most wishes noted of one plugin: past that nothing new is noted, and its cards are refused. */
export const WISHES_MAX = 200;

/** How long a key's last use stands before another writes it again, in ms. */
const USE_NOTED_MS = 60_000;

const Named = obj({ key: str() });

const Wish = obj({ plugin: str(), name: str(), workspace: str<WorkspaceId | "">(), why: str() });
const Use = obj({ plugin: str(), why: str(), allowed: bool(), readAt: int() });

/** The keys, for this plugin's server code. */
export const KeyStore = secretsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		keys: queries(KeyRow, { all: obj({}) }),
		/** Every key, now. */
		rows: method(obj({}), arr(KeyRow)),
		/** One value, decrypted now. */
		read: method(Named, str()),
		add: method(obj({ name: str(), value: str(), about: str(), scope: Scope, machine: opt(MachineId) }), Saved),
		replace: method(obj({ key: str(), value: str() })),
		change: method(obj({ key: str(), about: opt(str()), scope: opt(Scope) }), Saved),
		extend: method(obj({ key: str(), place: opt(union([WorkspaceId, nul()])), machine: opt(MachineId) }), Saved),
		dropMachine: method(obj({ key: str(), machine: MachineId })),
		remove: method(Named),
		used: method(Named),
		/** Whether `plugin` may read the key. */
		mayRead: method(obj({ key: str(), plugin: str() }), bool()),
		/** One value for `plugin`; `null`: it may not read it. */
		readFor: method(obj({ key: str(), plugin: str() }), union([str(), nul()])),
		allow: method(obj({ key: str(), plugin: str() })),
		disallow: method(obj({ key: str(), plugin: str() })),
		/** Notes what a plugin asks for. */
		wish: method(
			obj({ plugin: str(), name: str(), workspace: str<WorkspaceId | "">(), why: str() }),
			obj({ ask: str(), refused: bool() }),
		),
		/** A new card's name for a wish whose card was settled. */
		askAnew: method(obj({ plugin: str(), name: str(), workspace: str<WorkspaceId | "">() }), obj({ ask: str() })),
		/** Notes the card raised for a wish. */
		raised: method(obj({ ask: str(), request: str<RequestId>() })),
		/** The cards raised for `plugin`'s wishes for `name`, in every place. */
		cards: method(obj({ plugin: str(), name: str() }), arr(str<RequestId>())),
		refuse: method(obj({ plugin: str(), name: str() })),
		/** The wish a card is about; `null`: there is none, or the owner said no since. */
		asked: method(obj({ ask: str() }), union([Wish, nul()])),
		/** The plugins that asked for the key's name or may read it. */
		plugins: method(Named, arr(Use)),
	},
});

/** The key of `rows` that is used in one of the places `scope` says; two of one name never share a place. */
function sharing<Row extends Pick<KeyRow, "key" | "scope">>(rows: readonly Row[], scope: Scope): Row | undefined {
	return rows.find((row) =>
		row.scope.kind === "places" && scope.kind === "places"
			? row.scope.places.some((place) => scope.places.includes(place))
			: row.scope.kind === scope.kind,
	);
}

type Stored = RowOf<ColumnsOf<typeof Keys>>;

/** `scope` with `place` in it too; `null`: everywhere. */
function widened(scope: Scope, place: WorkspaceId | null): Scope {
	if (place === null || scope.kind === "everywhere") return EVERYWHERE;
	return { kind: "places", places: [...new Set([...scope.places, place])] };
}

/** A row without its ticket. */
const shown = ({ key, name, about, scope, machines, savedAt, usedAt }: Omit<Stored, "token">): KeyRow => ({
	key,
	name,
	about,
	scope,
	machines: machines ?? [],
	savedAt,
	usedAt,
});

/** Refuses with `text` for logs and agents, and `message` for the owner. Neither has a value in it. */
const refuse = (text: string, message: MessageData) => invalid("args", `secrets: ${text}`, { message });

/** Serves `KeyStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		KeyStore,
		(_params, self) => {
			const keys = self.table(Keys);
			const grants = self.table(Grants);
			const wishes = self.table(Wishes);
			const vault = self.get(Secrets, {});
			const owner = self.get(OneThing, { kind: SecretsToolsKind.name });
			// Pi's vault takes nothing before its own thing is made, on a Pi's first start.
			const fileVault = self.get(OneThing, { kind: FileVaultKind.name });
			type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
			const every = async (tx: Tx) => {
				const found = [];
				for await (const row of tx.rows(keys, query(Keys))) found.push(row);
				return found;
			};
			const wishesOf = async (tx: Tx) => {
				const all = [];
				for await (const row of tx.rows(wishes, query(Wishes))) all.push(row);
				return all;
			};
			const grantsOf = async (tx: Tx, key: string) => {
				const all = [];
				const those = query(Grants).where((row) => eq(row.key, key));
				for await (const row of tx.rows(grants, those)) all.push(row);
				return all;
			};
			/**
			 * Notes on every wish of `plugin` for `name` whether the owner said no. After a yes the refused ones start
			 * anew: their cards were declined.
			 */
			const answer = async (tx: Tx, plugin: string, name: string, refused: boolean) => {
				for (const { workspace, ...row } of await wishesOf(tx))
					if (row.plugin === plugin && row.name === name && row.refused !== refused)
						tx.update(
							wishes,
							{ plugin, name, workspace },
							refused ? { refused } : { refused, ask: uuidv7(), request: undefined },
						);
			};
			const found = async (tx: Tx, key: string) => {
				const row = await tx.get(keys, { key });
				if (row === undefined) throw refuse(`no key ${key}`, messages.message("gone"));
				return row;
			};
			/** Another key of `row`'s name that is used in one of the places `scope` says. */
			const clash = async (tx: Tx, row: Pick<Stored, "key" | "name">, scope: Scope) =>
				sharing(
					(await every(tx)).filter((each) => each.name === row.name && each.key !== row.key),
					scope,
				)?.key;
			/** `value` as it is kept; refused by `name`, never repeating it. */
			const checked = (name: string, value: string): Uint8Array => {
				const text = tidied(value);
				const wrong = wrongValue(text);
				if (wrong === "short") throw refuse(`the value of ${name} is too short`, messages.message("tooShort"));
				if (wrong === "long") throw refuse(`the value of ${name} is too long`, messages.message("tooLong"));
				if (wrong === "unseen")
					throw refuse(`the value of ${name} has characters no one sees`, messages.message("unseen"));
				return new TextEncoder().encode(text);
			};
			const openValue = async (key: string, ctx: Parameters<typeof self.tx>[1] & object): Promise<string> => {
				const { name, token } = await self.tx((tx) => found(tx, key), ctx);
				try {
					const request = { thing: owner.thing.value, token };
					return await withSecret(vault, request, (bytes) => new TextDecoder().decode(bytes), ctx);
				} catch (error) {
					if (!valueUnavailable(error)) throw error;
					throw new PluginError(
						secretsPlugin.id("lost"),
						`secrets: the value of ${name} can't be opened on this Pi`,
						{ message: messages.message("lost") },
					);
				}
			};
			self.open(
				async (ctx) => {
					const thing = owner.thing.value;
					// Not seeded yet: the plugin's first start, with nothing kept.
					if (thing === "") return;
					const rows = await self.tx(every, ctx);
					await vault.keepOnly({ thing, tokens: rows.map(({ token }) => token) }, ctx);
				},
				() => {},
			);
			return {
				keys: self.queries(
					keys,
					{
						map: shown,
						reads: ["key", "name", "about", "scope", "machines", "savedAt", "usedAt"],
					},
					// By `by_name`.
					{ all: (_args: Record<never, never>) => query(Keys).orderBy((row) => row.name, "asc") },
				),
				rows: async (_args, ctx) => (await self.tx(every, ctx)).map(shown),
				read: ({ key }, ctx) => openValue(key, ctx),
				add: async ({ name, value, about, scope, machine }, ctx) => {
					const wrong = wrongName(name);
					if (wrong !== undefined)
						throw refuse(
							`${name} can't name a key`,
							messages.message(wrong === "form" ? "nameWrong" : "nameTaken"),
						);
					const bytes = checked(name, value);
					const taken = async (tx: Tx) =>
						sharing(
							(await every(tx)).filter((row) => row.name === name),
							scope,
						)?.key;
					const before = await self.tx(taken, ctx);
					if (before !== undefined) return { kind: "taken" as const, key: before };
					const thing = await until(owner.thing, (id) => id !== "", ctx);
					await until(fileVault.thing, (id) => id !== "", ctx);
					const token = await vault.put({ thing, value: bytes }, ctx);
					bytes.fill(0);
					const key = uuidv7();
					const made = await self.tx(async (tx) => {
						const other = await taken(tx);
						if (other !== undefined) return other;
						const savedAt = epochNow();
						const machines = machine === undefined ? [] : [machine];
						tx.put(keys, { key, name, about: about.trim(), scope, machines, token, savedAt, usedAt: 0 });
						return undefined;
					}, ctx);
					if (made === undefined) return { kind: "saved" as const, key };
					await vault.remove({ thing, token }, ctx);
					return { kind: "taken" as const, key: made };
				},
				replace: async ({ key, value }, ctx) => {
					const { name, token } = await self.tx((tx) => found(tx, key), ctx);
					const bytes = checked(name, value);
					const thing = owner.thing.value;
					let next = token;
					try {
						await vault.replace({ thing, token, value: bytes }, ctx);
					} catch (error) {
						// The old value is out of reach (a restored Pi without its vault's key): a new one takes its place.
						if (!valueUnavailable(error)) throw error;
						next = await vault.put({ thing, value: bytes }, ctx);
					}
					bytes.fill(0);
					await self.tx(async (tx) => {
						await found(tx, key);
						tx.update(keys, { key }, { token: next, savedAt: epochNow() });
					}, ctx);
					return null;
				},
				change: ({ key, about, scope }, ctx) =>
					self.tx(async (tx) => {
						const row = await found(tx, key);
						const other = scope === undefined ? undefined : await clash(tx, row, scope);
						if (other !== undefined) return { kind: "taken" as const, key: other };
						tx.update(
							keys,
							{ key },
							{
								...(about === undefined ? {} : { about: about.trim() }),
								...(scope === undefined ? {} : { scope }),
							},
						);
						return { kind: "saved" as const, key };
					}, ctx),
				extend: ({ key, place, machine }, ctx) =>
					self.tx(async (tx) => {
						const row = await found(tx, key);
						const scope = place === undefined ? row.scope : widened(row.scope, place);
						const other = await clash(tx, row, scope);
						if (other !== undefined) return { kind: "taken" as const, key: other };
						const machines = [...new Set([...(row.machines ?? []), ...(machine === undefined ? [] : [machine])])];
						tx.update(keys, { key }, { scope, machines });
						return { kind: "saved" as const, key };
					}, ctx),
				dropMachine: ({ key, machine }, ctx) =>
					self.tx(async (tx) => {
						const { machines } = await found(tx, key);
						tx.update(keys, { key }, { machines: (machines ?? []).filter((each) => each !== machine) });
						return null;
					}, ctx),
				remove: async ({ key }, ctx) => {
					const token = await self.tx(async (tx) => {
						const row = await tx.get(keys, { key });
						if (row !== undefined) tx.delete(keys, { key });
						for (const { plugin } of await grantsOf(tx, key)) tx.delete(grants, { key, plugin });
						return row?.token;
					}, ctx);
					if (token === undefined) return null;
					try {
						await vault.remove({ thing: owner.thing.value, token }, ctx);
					} catch (error) {
						// No row names it any more; the next start removes it.
						reportError("secrets: a deleted key's encrypted value stays until the next start", error, ctx);
					}
					return null;
				},
				used: ({ key }, ctx) =>
					self.tx(async (tx) => {
						const row = await tx.get(keys, { key });
						const now = epochNow();
						if (row !== undefined && now - row.usedAt >= USE_NOTED_MS) tx.update(keys, { key }, { usedAt: now });
						return null;
					}, ctx),
				mayRead: (at, ctx) => self.tx(async (tx) => (await tx.get(grants, at)) !== undefined, ctx),
				readFor: async ({ key, plugin }, ctx) => {
					const allowed = await self.tx(async (tx) => {
						const grant = await tx.get(grants, { key, plugin });
						if (grant === undefined) return false;
						const now = epochNow();
						if (now - grant.readAt >= USE_NOTED_MS) tx.update(grants, { key, plugin }, { readAt: now });
						return true;
					}, ctx);
					return allowed ? openValue(key, ctx) : null;
				},
				allow: ({ key, plugin }, ctx) =>
					self.tx(async (tx) => {
						const { name } = await found(tx, key);
						if ((await tx.get(grants, { key, plugin })) === undefined) tx.put(grants, { key, plugin, readAt: 0 });
						await answer(tx, plugin, name, false);
						return null;
					}, ctx),
				disallow: ({ key, plugin }, ctx) =>
					self.tx(async (tx) => {
						const { name } = await found(tx, key);
						tx.delete(grants, { key, plugin });
						await answer(tx, plugin, name, true);
						return null;
					}, ctx),
				wish: ({ plugin, name, workspace, why }, ctx) =>
					self.tx(async (tx) => {
						const at = { plugin, name, workspace };
						const row = await tx.get(wishes, at);
						if (row !== undefined) {
							if (row.why !== why) tx.update(wishes, at, { why });
							return { ask: row.ask, refused: row.refused };
						}
						const its = (await wishesOf(tx)).filter((each) => each.plugin === plugin);
						if (its.length >= WISHES_MAX) return { ask: "", refused: true };
						// A no counts for the name, in whichever place it is asked for.
						const refused = its.some((each) => each.name === name && each.refused);
						const ask = uuidv7();
						tx.put(wishes, { ...at, why, ask, refused });
						return { ask, refused };
					}, ctx),
				askAnew: (at, ctx) =>
					self.tx(async (tx) => {
						const ask = uuidv7();
						tx.update(wishes, at, { ask, request: undefined });
						return { ask };
					}, ctx),
				raised: ({ ask, request }, ctx) =>
					self.tx(async (tx) => {
						const row = (await wishesOf(tx)).find((each) => each.ask === ask);
						if (row === undefined || row.request === request) return null;
						const { plugin, name, workspace } = row;
						tx.update(wishes, { plugin, name, workspace }, { request });
						return null;
					}, ctx),
				cards: ({ plugin, name }, ctx) =>
					self.tx(
						async (tx) =>
							(await wishesOf(tx)).flatMap((row) =>
								row.plugin === plugin && row.name === name && row.request !== undefined ? [row.request] : [],
							),
						ctx,
					),
				refuse: ({ plugin, name }, ctx) =>
					self.tx(async (tx) => {
						await answer(tx, plugin, name, true);
						return null;
					}, ctx),
				asked: ({ ask }, ctx) =>
					self.tx(async (tx) => {
						const row = (await wishesOf(tx)).find((each) => each.ask === ask);
						if (row === undefined || row.refused) return null;
						const { plugin, name, workspace, why } = row;
						return { plugin, name, workspace, why };
					}, ctx),
				plugins: ({ key }, ctx) =>
					self.tx(async (tx) => {
						const { name } = await found(tx, key);
						const uses = new Map<string, Static<typeof Use>>();
						for (const { plugin, why, ...wish } of await wishesOf(tx))
							if (wish.name === name) uses.set(plugin, { plugin, why, allowed: false, readAt: 0 });
						for (const { plugin, readAt } of await grantsOf(tx, key))
							uses.set(plugin, { plugin, why: uses.get(plugin)?.why ?? "", allowed: true, readAt });
						return [...uses.values()].toSorted((a, b) => a.plugin.localeCompare(b.plugin));
					}, ctx),
			};
		},
		// Values pass through it: no trace of its calls.
		{ untraced: true },
	);
}
