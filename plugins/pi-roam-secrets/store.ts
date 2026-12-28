// The keys on the server: one row each with everything but the value, and Pi's vault (`Secrets`) for the values, all of
// them owned by the plugin's seeded thing. Logins and notes are in a table of their own (`item-store.ts`), so that what
// reads keys for agents and plugins never meets one. Server code only; it checks no caller. A value is encrypted before its row
// names it, and a row goes before its value does, so what a crash leaves is at most a value no row names: those are
// removed as the store starts.

import {
	arr,
	bool,
	type ColumnsOf,
	type Ctx,
	type EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type RequestId,
	type RowOf,
	type Static,
	str,
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { SecretsToolsKind } from "./contract.ts";
import { ITEM_MEMBERS, itemStore } from "./item-store.ts";
import { messages } from "./messages.ts";
import { EVERYWHERE, KeyRow, Saved, Scope, WholeKey } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { tidied, wrongName, wrongValue } from "./rules.ts";
import { later, refuse, vaultValues } from "./values.ts";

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
export const KeysV2 = evolveTable(KeysV1, (t) =>
	t.add("machines", opt(json(arr(str<MachineId>()), { version: 1 }))).drop("elsewhere"),
);

/**
 * Version 3 counts a key's changes (`Rev` in `own.ts`). It also came with the logins and notes and keeps an older plugin
 * off a store that has them: as it starts, that one removes every value from the vault that no key names.
 */
const Keys = evolveTable(KeysV2, (t) => t.add("rev", int({ default: 0 })));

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
		/** The keys of one name with the plugins that may read each, all of one moment. */
		whole: method(obj({ name: str() }), arr(WholeKey)),
		/** One value, decrypted now. */
		read: method(Named, str()),
		add: method(
			obj({
				name: str(),
				value: str(),
				about: str(),
				scope: Scope,
				machine: opt(MachineId),
				plugin: opt(str()),
			}),
			Saved,
		),
		replace: method(obj({ key: str(), rev: int(), value: str(), machine: opt(MachineId) }), Saved),
		change: method(obj({ key: str(), rev: int(), about: opt(str()), scope: opt(Scope) }), Saved),
		extend: method(
			obj({
				key: str(),
				rev: int(),
				place: opt(union([WorkspaceId, nul()])),
				machine: opt(MachineId),
				plugin: opt(str()),
			}),
			Saved,
		),
		dropMachine: method(obj({ key: str(), machine: MachineId })),
		remove: method(Named),
		used: method(Named),
		/** Whether `plugin` may read the key. */
		mayRead: method(obj({ key: str(), plugin: str() }), bool()),
		/** One value for `plugin`; `null`: it may not read it. */
		readFor: method(obj({ key: str(), plugin: str() }), union([str(), nul()])),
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
		plugins: method(Named, obj({ rev: int(), uses: arr(Use) })),
		...ITEM_MEMBERS,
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

/** The machines of `row` with `machine` among them. */
const withMachine = (row: Pick<Stored, "machines">, machine: MachineId | undefined) => [
	...new Set([...(row.machines ?? []), ...(machine === undefined ? [] : [machine])]),
];

export const CHANGED: Saved = { kind: "changed" };

/** A row without its ticket. */
const shown = ({ key, rev, name, about, scope, machines, savedAt, usedAt }: Omit<Stored, "token">): KeyRow => ({
	key,
	rev,
	name,
	about,
	scope,
	machines: machines ?? [],
	savedAt,
	usedAt,
});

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
			/** Another key or login of `row`'s name that agents may use in one of the places `scope` says. */
			const clash = async (tx: Tx, row: { readonly key: string; readonly name: string }, scope: Scope) =>
				sharing(
					[...(await every(tx)), ...(await items.shared(tx))].filter(
						(each) => each.name === row.name && each.key !== row.key,
					),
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
			const values = vaultValues(vault, owner, fileVault);
			const openValue = async (key: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> =>
				(
					await values.open(
						() => self.tx((tx) => found(tx, key), ctx),
						({ name }) => name,
						ctx,
					)
				).text;
			/** Writes a change of the key `row`, which counts (`Rev`). */
			const write = (tx: Tx, row: Stored, change: Partial<Omit<Stored, "key" | "rev">>) =>
				tx.update(keys, { key: row.key }, { ...change, rev: row.rev + 1 });
			/** Lets `plugin` read the key. */
			const grant = async (tx: Tx, { key, name }: Pick<Stored, "key" | "name">, plugin: string) => {
				if ((await tx.get(grants, { key, plugin })) === undefined) tx.put(grants, { key, plugin, readAt: 0 });
				await answer(tx, plugin, name, false);
			};
			const items = itemStore(self, values, clash);
			self.open(
				async (ctx) => {
					const thing = owner.thing.value;
					// Not seeded yet: the plugin's first start, with nothing kept.
					if (thing === "") return;
					const rows = await self.tx(every, ctx);
					const tokens = [...rows.map(({ token }) => token), ...(await self.tx(items.tokens, ctx))];
					await vault.keepOnly({ thing, tokens }, ctx);
				},
				() => {},
			);
			return {
				keys: self.queries(
					keys,
					{
						map: shown,
						reads: ["key", "rev", "name", "about", "scope", "machines", "savedAt", "usedAt"],
					},
					// By `by_name`.
					{ all: (_args: Record<never, never>) => query(Keys).orderBy((row) => row.name, "asc") },
				),
				rows: async (_args, ctx) => (await self.tx(every, ctx)).map(shown),
				whole: ({ name }, ctx) =>
					self.tx(async (tx) => {
						const all = [];
						for (const row of (await every(tx)).filter((each) => each.name === name))
							all.push({ ...shown(row), readers: (await grantsOf(tx, row.key)).map(({ plugin }) => plugin) });
						return all;
					}, ctx),
				read: ({ key }, ctx) => openValue(key, ctx),
				add: async ({ name, value, about, scope, machine, plugin }, ctx) => {
					const wrong = wrongName(name);
					if (wrong !== undefined)
						throw refuse(
							`${name} can't name a key`,
							messages.message(wrong === "form" ? "nameWrong" : "nameTaken"),
						);
					const bytes = checked(name, value);
					const taken = (tx: Tx) => clash(tx, { key: "", name }, scope);
					const before = await self.tx(taken, ctx);
					if (before !== undefined) return { kind: "taken" as const, key: before };
					const token = await values.put(bytes, ctx);
					const key = uuidv7();
					const made = await self.tx(async (tx) => {
						const other = await taken(tx);
						if (other !== undefined) return other;
						const savedAt = epochNow();
						const machines = machine === undefined ? [] : [machine];
						const row = { key, rev: 0, name, about: about.trim(), scope, machines, token, savedAt, usedAt: 0 };
						tx.put(keys, row);
						if (plugin !== undefined) await grant(tx, row, plugin);
						return undefined;
					}, ctx);
					if (made === undefined) return { kind: "saved" as const, key, rev: 0 };
					await values.drop(token, ctx);
					return { kind: "taken" as const, key: made };
				},
				replace: async ({ key, rev, value, machine }, ctx) => {
					const before = await self.tx((tx) => found(tx, key), ctx);
					if (before.rev !== rev) return CHANGED;
					// A value of its own first: the key gets it only if it is still the same once the vault is done.
					const token = await values.put(checked(before.name, value), ctx);
					// Only an answer says what became of it. A change that fails may have been written or not (a full disk, an end in
					// the middle), so both values stay then, and the next start removes the one no row names.
					const old = await self.tx(async (tx) => {
						const row = await found(tx, key);
						if (row.rev !== rev) return undefined;
						write(tx, row, { token, savedAt: later(row.savedAt), machines: withMachine(row, machine) });
						return row.token;
					}, ctx);
					await values.drop(old ?? token, ctx);
					return old === undefined ? CHANGED : { kind: "saved" as const, key, rev: rev + 1 };
				},
				change: ({ key, rev, about, scope }, ctx) =>
					self.tx(async (tx) => {
						const row = await found(tx, key);
						if (row.rev !== rev) return CHANGED;
						const other = scope === undefined ? undefined : await clash(tx, row, scope);
						if (other !== undefined) return { kind: "taken" as const, key: other };
						write(tx, row, {
							...(about === undefined ? {} : { about: about.trim() }),
							...(scope === undefined ? {} : { scope }),
						});
						return { kind: "saved" as const, key, rev: rev + 1 };
					}, ctx),
				extend: ({ key, rev, place, machine, plugin }, ctx) =>
					self.tx(async (tx) => {
						const row = await found(tx, key);
						if (row.rev !== rev) return CHANGED;
						const scope = place === undefined ? row.scope : widened(row.scope, place);
						const other = await clash(tx, row, scope);
						if (other !== undefined) return { kind: "taken" as const, key: other };
						write(tx, row, { scope, machines: withMachine(row, machine) });
						if (plugin !== undefined) await grant(tx, row, plugin);
						return { kind: "saved" as const, key, rev: rev + 1 };
					}, ctx),
				dropMachine: ({ key, machine }, ctx) =>
					self.tx(async (tx) => {
						const row = await found(tx, key);
						write(tx, row, { machines: (row.machines ?? []).filter((each) => each !== machine) });
						return null;
					}, ctx),
				remove: async ({ key }, ctx) => {
					const token = await self.tx(async (tx) => {
						const row = await tx.get(keys, { key });
						if (row !== undefined) tx.delete(keys, { key });
						for (const { plugin } of await grantsOf(tx, key)) tx.delete(grants, { key, plugin });
						return row?.token;
					}, ctx);
					if (token !== undefined) await values.drop(token, ctx);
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
					if (!allowed) return null;
					const value = await openValue(key, ctx);
					// Opening can take a while: a permission taken back meanwhile counts.
					return (await self.tx((tx) => tx.get(grants, { key, plugin }), ctx)) === undefined ? null : value;
				},
				disallow: ({ key, plugin }, ctx) =>
					self.tx(async (tx) => {
						const row = await found(tx, key);
						tx.delete(grants, { key, plugin });
						write(tx, row, {});
						await answer(tx, plugin, row.name, true);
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
						const { name, rev } = await found(tx, key);
						const uses = new Map<string, Static<typeof Use>>();
						for (const { plugin, why, ...wish } of await wishesOf(tx))
							if (wish.name === name) uses.set(plugin, { plugin, why, allowed: false, readAt: 0 });
						for (const { plugin, readAt } of await grantsOf(tx, key))
							uses.set(plugin, { plugin, why: uses.get(plugin)?.why ?? "", allowed: true, readAt });
						return { rev, uses: [...uses.values()].toSorted((a, b) => a.plugin.localeCompare(b.plugin)) };
					}, ctx),
				...items.members,
			};
		},
		// Values pass through it: no trace of its calls.
		{ untraced: true },
	);
}
