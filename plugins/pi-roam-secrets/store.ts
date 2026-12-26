// The keys on the server: one row each with everything but the value, and Pi's vault (`Secrets`) for the values, all of
// them owned by the plugin's seeded thing. Server code only; it checks no caller. A value is encrypted before its row
// names it, and a row goes before its value does, so what a crash leaves is at most a value no row names: those are
// removed as the store starts.

import {
	arr,
	bool,
	type EpochMs,
	epochNow,
	type FacetHost,
	int,
	invalid,
	json,
	type MessageData,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	PluginError,
	queries,
	query,
	reportError,
	str,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SecretsToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { KeyRow, Saved, Scope } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { tidied, wrongName, wrongValue } from "./rules.ts";

const Keys = secretsPlugin.table("keys", {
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

/** How long a key's last use stands before another writes it again, in ms. */
const USE_NOTED_MS = 60_000;

const Named = obj({ key: str() });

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
		add: method(obj({ name: str(), value: str(), about: str(), scope: Scope, elsewhere: bool() }), Saved),
		replace: method(obj({ key: str(), value: str() })),
		change: method(obj({ key: str(), about: opt(str()), scope: opt(Scope), elsewhere: opt(bool()) }), Saved),
		remove: method(Named),
		used: method(Named),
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

/** A row without its ticket. */
const shown = ({ key, name, about, scope, elsewhere, savedAt, usedAt }: KeyRow): KeyRow => ({
	key,
	name,
	about,
	scope,
	elsewhere,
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
			const found = async (tx: Tx, key: string) => {
				const row = await tx.get(keys, { key });
				if (row === undefined) throw refuse(`no key ${key}`, messages.message("gone"));
				return row;
			};
			/** `value` as it is kept; refused by `name`, never repeating it. */
			const checked = (name: string, value: string): Uint8Array => {
				const text = tidied(value);
				const wrong = wrongValue(text);
				if (wrong === "short") throw refuse(`the value of ${name} is too short`, messages.message("tooShort"));
				if (wrong === "long") throw refuse(`the value of ${name} is too long`, messages.message("tooLong"));
				if (wrong === "binary") throw refuse(`the value of ${name} is no text`, messages.message("notText"));
				return new TextEncoder().encode(text);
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
						reads: ["key", "name", "about", "scope", "elsewhere", "savedAt", "usedAt"],
					},
					// By `by_name`.
					{ all: (_args: Record<never, never>) => query(Keys).orderBy((row) => row.name, "asc") },
				),
				rows: async (_args, ctx) => (await self.tx(every, ctx)).map(shown),
				read: async ({ key }, ctx) => {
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
				},
				add: async ({ name, value, about, scope, elsewhere }, ctx) => {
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
						tx.put(keys, { key, name, about: about.trim(), scope, elsewhere, token, savedAt, usedAt: 0 });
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
				change: ({ key, about, scope, elsewhere }, ctx) =>
					self.tx(async (tx) => {
						const row = await found(tx, key);
						if (scope !== undefined) {
							const others = (await every(tx)).filter((each) => each.name === row.name && each.key !== key);
							const other = sharing(others, scope);
							if (other !== undefined) return { kind: "taken" as const, key: other.key };
						}
						tx.update(
							keys,
							{ key },
							{
								...(about === undefined ? {} : { about: about.trim() }),
								...(scope === undefined ? {} : { scope }),
								...(elsewhere === undefined ? {} : { elsewhere }),
							},
						);
						return { kind: "saved" as const, key };
					}, ctx),
				remove: async ({ key }, ctx) => {
					const token = await self.tx(async (tx) => {
						const row = await tx.get(keys, { key });
						if (row !== undefined) tx.delete(keys, { key });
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
			};
		},
		// Values pass through it: no trace of its calls.
		{ untraced: true },
	);
}
