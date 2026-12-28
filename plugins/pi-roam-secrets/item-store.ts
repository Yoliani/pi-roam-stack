// The logins and notes on the server: a row each with its title, and one encrypted value with everything else of it.
// Part of the key store's object, so that a login's name for agents is checked against the keys' in one transaction.
// For agents, `logins` answers those the owner allowed; `server.ts` opens no other for a command.

import {
	arr,
	type ColumnsOf,
	type Ctx,
	type EpochMs,
	epochNow,
	gt,
	type Implementation,
	int,
	json,
	method,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type RowOf,
	type StoreSelf,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { type Agents, ItemRow, Part, Parts, Saved, Scope } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { hiddenAs, plainLine, titled, VALUE_MAX, wrongLoginName } from "./rules.ts";
import { CHANGED, type KeyStore } from "./store.ts";
import { later, refuse, type Values } from "./values.ts";

const Items = secretsPlugin.table("items", {
	version: 1,
	columns: {
		key: str(),
		/** Counts its changes (`Rev` in `own.ts`). */
		rev: int(),
		kind: str<"login" | "note">(),
		title: str(),
		/** The vault's ticket for `Parts` as JSON. */
		token: str(),
		/** A login's name for agents; empty: it is private, and the two after it are absent. */
		name: str(),
		scope: opt(json(Scope, { version: 1 })),
		machines: opt(json(arr(str<MachineId>()), { version: 1 })),
		savedAt: int<EpochMs>(),
		usedAt: int(),
	},
	key: ["key"],
	// By `by_name` agents' logins are found without reading a private one: how many of those there are doesn't show in the
	// time it takes.
	indexes: { by_title: ["title", "key"], by_name: ["name", "key"] },
});

type Stored = RowOf<ColumnsOf<typeof Items>>;

const Named = obj({ key: str() });
/** A login agents may use. */
const Login = obj({ key: str(), title: str(), name: str(), scope: Scope, machines: arr(MachineId) });

export const ITEM_MEMBERS = {
	items: queries(ItemRow, { all: obj({}) }),
	/** The logins agents may use, now. */
	logins: method(obj({}), arr(Login)),
	/** Everything encrypted of one, decrypted now, with the row it is of. */
	parts: method(Named, obj({ item: ItemRow, parts: Parts })),
	readPart: method(obj({ key: str(), part: Part }), str()),
	addItem: method(obj({ kind: oneOf("login", "note"), title: str(), parts: Parts }), Named),
	/** Without `password` that one stays. */
	changeItem: method(
		obj({
			key: str(),
			rev: int(),
			title: str(),
			website: str(),
			username: str(),
			password: opt(str()),
			note: str(),
		}),
		Saved,
	),
	share: method(obj({ key: str(), rev: int(), name: str(), scope: opt(Scope) }), Saved),
	unshare: method(Named),
	allowMachine: method(obj({ key: str(), rev: int(), machine: MachineId }), Saved),
	dropItemMachine: method(obj({ key: str(), machine: MachineId })),
	removeItem: method(Named),
	usedItem: method(Named),
};

const agentsOf = ({ name, scope, machines }: Pick<Stored, "name" | "scope" | "machines">): Agents =>
	name === "" || scope === undefined ? null : { name, scope, machines: machines ?? [] };

const shown = ({ key, rev, kind, title, name, scope, machines, savedAt, usedAt }: Omit<Stored, "token">): ItemRow => ({
	key,
	rev,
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
	const shared = async (tx: Tx) => {
		const all = [];
		const named = query(Items)
			.where((row) => gt(row.name, ""))
			.orderBy((row) => row.name, "asc");
		for await (const { kind, key, title, name, scope, machines } of tx.rows(items, named))
			if (kind === "login" && scope !== undefined) all.push({ key, title, name, scope, machines: machines ?? [] });
		return all;
	};
	const partsOf = async (key: string, ctx: Ctx<PiRoamPrincipal>) => {
		const { row, text } = await values.open(
			() => self.tx((tx) => found(tx, key), ctx),
			({ title }) => title,
			ctx,
		);
		return { item: shown(row), parts: JSON.parse(text) as Parts };
	};
	/** Writes a change of `row`, which counts. */
	const write = (tx: Tx, row: Stored, change: Partial<Omit<Stored, "key" | "rev">>) =>
		tx.update(items, { key: row.key }, { ...change, rev: row.rev + 1 });

	const members: Pick<Implementation<typeof KeyStore, Ctx<PiRoamPrincipal>>, keyof typeof ITEM_MEMBERS> = {
		items: self.queries(
			items,
			{ map: shown, reads: ["key", "rev", "kind", "title", "name", "scope", "machines", "savedAt", "usedAt"] },
			// By `by_title`.
			{ all: (_args: Record<never, never>) => query(Items).orderBy((row) => row.title, "asc") },
		),
		logins: (_args, ctx) => self.tx(shared, ctx),
		parts: ({ key }, ctx) => partsOf(key, ctx),
		readPart: async ({ key, part }, ctx) => (await partsOf(key, ctx)).parts[part],
		addItem: async ({ kind, title: given, parts }, ctx) => {
			const title = titled(given);
			if (title === "") throw refuse("it has no title", messages.message("titleNone"));
			const token = await values.put(sealed(title, kind, parts), ctx);
			const key = uuidv7();
			await self.tx(async (tx) => {
				tx.put(items, { key, rev: 0, kind, title, name: "", token, savedAt: epochNow(), usedAt: 0 });
			}, ctx);
			return { key };
		},
		changeItem: async ({ key, rev, title: given, password, ...rest }, ctx) => {
			const title = titled(given);
			if (title === "") throw refuse("it has no title", messages.message("titleNone"));
			const before = await self.tx((tx) => found(tx, key), ctx);
			if (before.rev !== rev) return CHANGED;
			// A value that is lost can be saved anew, with a password.
			const kept = password ?? (await partsOf(key, ctx)).parts.password;
			if (before.name !== "") checkHidable(title, kept);
			// A value of its own first: the row gets it only if it is still the same once the vault is done.
			const token = await values.put(sealed(title, before.kind, { ...rest, password: kept }), ctx);
			// Only an answer says what became of it (`replace` in `store.ts`).
			const old = await self.tx(async (tx) => {
				const row = await found(tx, key);
				if (row.rev !== rev) return undefined;
				write(tx, row, { title, token, savedAt: later(row.savedAt) });
				return row.token;
			}, ctx);
			await values.drop(old ?? token, ctx);
			return old === undefined ? CHANGED : { kind: "saved" as const, key, rev: rev + 1 };
		},
		share: async ({ key, rev, name, scope: asked }, ctx) => {
			const wrong = wrongLoginName(name);
			if (wrong !== undefined)
				throw refuse(`${name} can't name a login`, messages.message(wrong === "form" ? "nameWrong" : "nameTaken"));
			const before = await self.tx((tx) => loginAt(tx, key), ctx);
			if (before.rev !== rev) return CHANGED;
			// One agents have already was checked then, and at each change: to take back a place needs no vault.
			if (before.name === "") checkHidable(before.title, (await partsOf(key, ctx)).parts.password);
			return self.tx(async (tx) => {
				const row = await loginAt(tx, key);
				if (row.rev !== rev) return CHANGED;
				const scope = asked ?? row.scope;
				if (scope === undefined)
					throw refuse("where agents may use it isn't said", messages.message("chooseWhere"));
				const other = await clash(tx, { key, name }, scope);
				if (other !== undefined) return { kind: "taken" as const, key: other };
				write(tx, row, { name, scope, machines: row.machines ?? [] });
				return { kind: "saved" as const, key, rev: rev + 1 };
			}, ctx);
		},
		unshare: ({ key }, ctx) =>
			self.tx(async (tx) => {
				const none = { name: "", scope: undefined, machines: undefined, usedAt: 0 };
				write(tx, await found(tx, key), none);
				return null;
			}, ctx),
		allowMachine: ({ key, rev, machine }, ctx) =>
			self.tx(async (tx) => {
				const row = await loginAt(tx, key);
				if (row.rev !== rev) return CHANGED;
				if (row.name === "") throw refuse("the login is private", messages.message("itemPrivate"));
				write(tx, row, { machines: [...new Set([...(row.machines ?? []), machine])] });
				return { kind: "saved" as const, key, rev: rev + 1 };
			}, ctx),
		dropItemMachine: ({ key, machine }, ctx) =>
			self.tx(async (tx) => {
				const row = await loginAt(tx, key);
				// A private one has none, and none is written: its columns stay absent together.
				if (row.machines !== undefined)
					write(tx, row, { machines: row.machines.filter((each) => each !== machine) });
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
				if (row !== undefined && row.name !== "") tx.update(items, { key }, { usedAt: epochNow() });
				return null;
			}, ctx),
	};
	return { members, shared, tokens: async (tx: Tx) => (await every(tx)).map(({ token }) => token) };
}

type Tx = Parameters<Parameters<StoreSelf<PiRoamPrincipal>["tx"]>[0]>[0];
