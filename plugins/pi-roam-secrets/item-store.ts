// The logins and notes on the server: a row each with its title, and one encrypted value with everything else of it.
// Part of the key store's object, so that a login's name for agents is checked against the keys' in one transaction.
// For agents, `logins` answers those the owner allowed; `server.ts` opens no other for a command.

import {
	arr,
	bool,
	type ColumnsOf,
	type Ctx,
	type EpochMs,
	epochNow,
	type Implementation,
	int,
	json,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type RowOf,
	type StoreSelf,
	str,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { Agents, ItemRow, Part, Parts, Saved, Scope, sameAgents } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { hiddenAs, plainLine, titled, VALUE_MAX, wrongLoginName } from "./rules.ts";
import type { KeyStore } from "./store.ts";
import { refuse, type Values } from "./values.ts";

const Items = secretsPlugin.table("items", {
	version: 1,
	columns: {
		key: str(),
		kind: str<"login" | "note">(),
		title: str(),
		/** The vault's ticket for `Parts` as JSON. */
		token: str(),
		/** A login's name for agents; absent: it is private, and so are the two after it. */
		name: opt(str()),
		scope: opt(json(Scope, { version: 1 })),
		machines: opt(json(arr(str<MachineId>()), { version: 1 })),
		savedAt: int<EpochMs>(),
		usedAt: int(),
	},
	key: ["key"],
	indexes: { by_title: ["title", "key"] },
});

type Stored = RowOf<ColumnsOf<typeof Items>>;

const Named = obj({ key: str() });
/** A login agents may use. */
const Login = obj({ key: str(), title: str(), name: str(), scope: Scope, machines: arr(MachineId) });

export const ITEM_MEMBERS = {
	items: queries(ItemRow, { all: obj({}) }),
	/** The logins agents may use, now. */
	logins: method(obj({}), arr(Login)),
	/** Everything encrypted of one, decrypted now. */
	parts: method(Named, Parts),
	readPart: method(obj({ key: str(), part: Part }), str()),
	addItem: method(obj({ kind: oneOf("login", "note"), title: str(), parts: Parts }), Named),
	/** Without `password` that one stays. */
	changeItem: method(
		obj({
			key: str(),
			seen: int(),
			agents: Agents,
			title: str(),
			website: str(),
			username: str(),
			password: opt(str()),
			note: str(),
		}),
	),
	share: method(obj({ key: str(), was: union([str(), nul()]), name: str(), scope: opt(Scope) }), Saved),
	unshare: method(Named),
	allowMachine: method(obj({ key: str(), machine: MachineId, on: bool() })),
	removeItem: method(Named),
	usedItem: method(Named),
};

const agentsOf = ({ name, scope, machines }: Pick<Stored, "name" | "scope" | "machines">): Agents =>
	name === undefined || scope === undefined ? null : { name, scope, machines: machines ?? [] };

const shown = ({ key, kind, title, name, scope, machines, savedAt, usedAt }: Omit<Stored, "token">): ItemRow => ({
	key,
	kind,
	title,
	agents: agentsOf({ name, scope, machines }),
	savedAt,
	usedAt,
});

/** `parts` as they are kept; refused by the title, never repeating a part. */
function sealed(title: string, kind: Stored["kind"], parts: Parts): Uint8Array {
	const { password, note } = parts;
	const [website, username] = [parts.website.trim(), parts.username.trim()];
	if (kind === "note" ? note.trim() === "" : `${website}${username}${password}${note.trim()}` === "")
		throw refuse(`${title} is empty`, messages.message("itemEmpty"));
	if (!plainLine(website) || !plainLine(username))
		throw refuse(`${title} has characters no one sees`, messages.message("unseen"));
	const kept: Parts =
		kind === "note" ? { website: "", username: "", password: "", note } : { website, username, password, note };
	const bytes = new TextEncoder().encode(JSON.stringify(kept));
	if (bytes.length > VALUE_MAX) throw refuse(`${title} is too long`, messages.message("tooLong"));
	return bytes;
}

/** Refuses a password that can't be hidden in a command's output, saying why. */
function checkHidable(title: string, password: string): void {
	const as = hiddenAs(password);
	if (as === "ok") return;
	throw refuse(
		`the password of ${title} can't be hidden in a command's output, so agents may not have it`,
		messages.message(as === "unseen" ? "passwordUnseen" : as === "none" ? "passwordNone" : "passwordShort"),
	);
}

/** The logins' and notes' part of the store. `clash`: another key or login of a name in one of a scope's places. */
export function itemStore(
	self: StoreSelf<PiRoamPrincipal>,
	values: Values,
	clash: (tx: Tx, row: { readonly key: string; readonly name: string }, scope: Scope) => Promise<string | undefined>,
) {
	const items = self.table(Items);
	const every = async (tx: Tx) => {
		const all = [];
		for await (const row of tx.rows(items, query(Items))) all.push(row);
		return all;
	};
	const found = async (tx: Tx, key: string) => {
		const row = await tx.get(items, { key });
		if (row === undefined) throw refuse(`no item ${key}`, messages.message("itemGone"));
		return row;
	};
	const loginAt = async (tx: Tx, key: string) => {
		const row = await found(tx, key);
		if (row.kind !== "login") throw refuse("a note is never for agents", messages.message("noteNever"));
		return row;
	};
	/** The logins agents may use. */
	const shared = async (tx: Tx) =>
		(await every(tx)).flatMap(({ kind, key, title, name, scope, machines }) =>
			kind === "login" && name !== undefined && scope !== undefined
				? [{ key, title, name, scope, machines: machines ?? [] }]
				: [],
		);
	const partsOf = async (key: string, ctx: Ctx<PiRoamPrincipal>): Promise<Parts> => {
		const read = async () => {
			const { title, token } = await self.tx((tx) => found(tx, key), ctx);
			return { name: title, token };
		};
		return JSON.parse(await values.open(read, ctx)) as Parts;
	};
	const changed = () => refuse("it was changed meanwhile", messages.message("itemChanged"));

	const members: Pick<Implementation<typeof KeyStore, Ctx<PiRoamPrincipal>>, keyof typeof ITEM_MEMBERS> = {
		items: self.queries(
			items,
			{ map: shown, reads: ["key", "kind", "title", "name", "scope", "machines", "savedAt", "usedAt"] },
			// By `by_title`.
			{ all: (_args: Record<never, never>) => query(Items).orderBy((row) => row.title, "asc") },
		),
		logins: (_args, ctx) => self.tx(shared, ctx),
		parts: ({ key }, ctx) => partsOf(key, ctx),
		readPart: async ({ key, part }, ctx) => (await partsOf(key, ctx))[part],
		addItem: async ({ kind, title: given, parts }, ctx) => {
			const title = titled(given);
			if (title === "") throw refuse("it has no title", messages.message("titleNone"));
			const token = await values.put(sealed(title, kind, parts), ctx);
			const key = uuidv7();
			await self.tx(async (tx) => {
				tx.put(items, { key, kind, title, token, savedAt: epochNow(), usedAt: 0 });
			}, ctx);
			return { key };
		},
		changeItem: async ({ key, seen, agents, title: given, password, ...rest }, ctx) => {
			const title = titled(given);
			if (title === "") throw refuse("it has no title", messages.message("titleNone"));
			const before = await self.tx((tx) => found(tx, key), ctx);
			if (before.savedAt !== seen || !sameAgents(agentsOf(before), agents)) throw changed();
			// A value that is lost can be saved anew, with a password.
			const kept = password ?? (await partsOf(key, ctx)).password;
			if (agents !== null) checkHidable(title, kept);
			const token = await values.put(sealed(title, before.kind, { ...rest, password: kept }), ctx);
			try {
				await self.tx(async (tx) => {
					const row = await found(tx, key);
					// Another change since would be lost to this one; agents allowed since would get what the form meant for
					// nobody, or for fewer.
					if (row.token !== before.token || !sameAgents(agentsOf(row), agents)) throw changed();
					tx.update(items, { key }, { title, token, savedAt: epochNow() });
				}, ctx);
			} catch (error) {
				await values.drop(token, ctx);
				throw error;
			}
			await values.drop(before.token, ctx);
			return null;
		},
		share: async ({ key, was, name, scope: asked }, ctx) => {
			const wrong = wrongLoginName(name);
			if (wrong !== undefined)
				throw refuse(`${name} can't name a login`, messages.message(wrong === "form" ? "nameWrong" : "nameTaken"));
			const before = await self.tx((tx) => loginAt(tx, key), ctx);
			checkHidable(before.title, (await partsOf(key, ctx)).password);
			return self.tx(async (tx) => {
				const row = await loginAt(tx, key);
				const scope = asked ?? row.scope;
				if (row.token !== before.token || (row.name ?? null) !== was || scope === undefined) throw changed();
				const other = await clash(tx, { key, name }, scope);
				if (other !== undefined) return { kind: "taken" as const, key: other };
				tx.update(items, { key }, { name, scope, machines: row.machines ?? [] });
				return { kind: "saved" as const, key };
			}, ctx);
		},
		unshare: ({ key }, ctx) =>
			self.tx(async (tx) => {
				await found(tx, key);
				tx.update(items, { key }, { name: undefined, scope: undefined, machines: undefined, usedAt: 0 });
				return null;
			}, ctx),
		allowMachine: ({ key, machine, on }, ctx) =>
			self.tx(async (tx) => {
				const row = await loginAt(tx, key);
				if (row.name === undefined) throw refuse("the login is private", messages.message("itemPrivate"));
				const others = (row.machines ?? []).filter((each) => each !== machine);
				tx.update(items, { key }, { machines: on ? [...others, machine] : others });
				return null;
			}, ctx),
		removeItem: async ({ key }, ctx) => {
			const token = await self.tx(async (tx) => {
				const row = await tx.get(items, { key });
				if (row !== undefined) tx.delete(items, { key });
				return row?.token;
			}, ctx);
			if (token !== undefined) await values.drop(token, ctx);
			return null;
		},
		usedItem: ({ key }, ctx) =>
			self.tx(async (tx) => {
				const row = await tx.get(items, { key });
				if (row?.name !== undefined) tx.update(items, { key }, { usedAt: epochNow() });
				return null;
			}, ctx),
	};
	return { members, shared, tokens: async (tx: Tx) => (await every(tx)).map(({ token }) => token) };
}

type Tx = Parameters<Parameters<StoreSelf<PiRoamPrincipal>["tx"]>[0]>[0];
