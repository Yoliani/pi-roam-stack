// The accounts Pi keeps: whose each is, where it belongs, its rules, and which secret opens it. Never the secret itself.
import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	invalid,
	json,
	map,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	type ThingId,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { AccountId } from "../activity.ts";
import { Added, AddedV1, AddedV2 } from "../added.ts";
import type { ConnectionsId } from "../contract.ts";
import { connectionsPlugin } from "../plugin.ts";
import type { SignInProblemKey } from "../problems.ts";
import { Rule, START_RULES, ToolRule } from "../rules.ts";
import { PROVIDER_IDS, ProviderId, ServiceId } from "../services.ts";

/** Where an account belongs: a place's connections thing, or everybody's own accounts. */
export const PERSONAL = "personal";
export const PlaceId = str<ConnectionsId | typeof PERSONAL>();
export type PlaceId = Static<typeof PlaceId>;

const Owner = str<PersonId | "">();
const COLUMNS = {
	account: AccountId,
	place: PlaceId,
	/** Whose it is alone: set exactly for `PERSONAL`. */
	owner: Owner,
	/** Who signed in, `""` when that isn't known. */
	by: Owner,
	service: str(),
	name: str(),
	/** Its token in Secrets, `""` before the first sign-in. */
	token: str(),
	standard: bool(),
	/** One of an earlier version whose person isn't known stays off. */
	claimed: bool(),
	since: EpochMs,
};
const BODY = { added: union([Added, nul()]), rules: map(Rule), toolRules: map(ToolRule) };
export const AccountRow = obj({ ...COLUMNS, ...BODY });
export type AccountRow = Static<typeof AccountRow>;

/** The first version, which old stores start from: never changed. */
export const AccountTableV1 = connectionsPlugin.table("accounts", {
	version: 1,
	columns: {
		...COLUMNS,
		added: json(union([AddedV1, nul()]), { version: 1 }),
		rules: json(BODY.rules, { version: 1 }),
		toolRules: json(BODY.toolRules, { version: 1 }),
	},
	key: ["account"],
	indexes: { by_place: ["place", "since", "account"], by_owner: ["owner", "account"], by_person: ["by", "account"] },
});

/** Version 2: an added service may be used through a pack. What version 1 kept reads the same. */
const AccountTableV2 = evolveTable(AccountTableV1, (t) =>
	t.json(
		"added",
		json(union([AddedV2, nul()]), { version: 2, migrate: (old) => old as Static<typeof AddedV2> | null }),
	),
);
/** Version 3: it may be signed in to with an app of one's own. */
const AccountTable = evolveTable(AccountTableV2, (t) =>
	t.json("added", json(BODY.added, { version: 3, migrate: (old) => old as Added | null })),
);

/** A provider's client: Pi's own (`person` is `""`), or one a person brought for themselves. */
const ClientRow = obj({ provider: ProviderId, person: Owner, token: str() });
export type ClientRow = Static<typeof ClientRow>;
const ClientTable = connectionsPlugin.table("clients", {
	version: 1,
	columns: { provider: str<ProviderId>(), person: Owner, token: str() },
	key: ["provider", "person"],
});

/** A secret nothing uses any more, to be taken out. */
export const Loose = obj({ place: PlaceId, token: str() });
export type Loose = Static<typeof Loose>;
const SignedIn = obj({
	place: PlaceId,
	owner: Owner,
	by: PersonId,
	service: ServiceId,
	/** The address there, `""` when the service says none. */
	address: str(),
	token: str(),
	account: opt(AccountId),
	/** The service of a new account, when it isn't built in. */
	added: opt(Added),
});

export const Book = connectionsPlugin.local("book", {
	version: 1,
	params: {},
	members: {
		accounts: queries(AccountRow, { all: obj({}), ofPlace: obj({ place: PlaceId }) }),
		clients: queries(ClientRow, { all: obj({}) }),
		read: method(obj({ account: AccountId }), union([AccountRow, nul()])),
		/** Adds a service that needs no sign-in, or answers the one that is there. */
		add: method(obj({ place: PlaceId, owner: Owner, by: PersonId, added: Added }), AccountId),
		/** Keeps a sign-in: a new account, or the one it was for. The same address stays one account. */
		signedIn: method(SignedIn, obj({ account: AccountId, loose: arr(Loose) })),
		/** What an address turned out to be, for an account without one. */
		setName: method(obj({ account: AccountId, name: str() })),
		setRules: method(obj({ account: AccountId, rules: opt(map(Rule)), toolRules: opt(map(ToolRule)) })),
		setStandard: method(obj({ account: AccountId })),
		remove: method(obj({ account: AccountId }), arr(Loose)),
		/** To another place or person, with the secret it has there. Refused when that has the same one. */
		move: method(obj({ account: AccountId, place: PlaceId, owner: Owner, token: str() }), arr(Loose)),
		/** Takes in accounts of an earlier version, once. Answers those it didn't have yet. */
		takeIn: method(arr(AccountRow), arr(AccountId)),
		setClient: method(ClientRow, arr(Loose)),
		forgetPerson: method(obj({ person: PersonId }), arr(Loose)),
		clear: method(obj({ place: PlaceId })),
	},
});

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function serveBook(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Book, (_params, self) => {
		const accounts = self.table(AccountTable);
		const clients = self.table(ClientTable);
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		const all = async (tx: Tx, place: PlaceId) => {
			const rows: AccountRow[] = [];
			const from = query(AccountTable)
				.where((row) => eq(row.place, place))
				.orderBy((row) => row.since);
			for (
				let page = await tx.page(accounts, from, 200);
				;
				page = await tx.page(accounts, from, 200, { after: page.next })
			) {
				rows.push(...page.items);
				if (page.next === undefined) return rows;
			}
		};
		/** The others of the same service that belong to the same place and person. */
		const beside = async (tx: Tx, of: Pick<AccountRow, "place" | "owner" | "service">, but = "") =>
			(await all(tx, of.place)).filter(
				({ account, claimed, owner, service }) =>
					claimed && account !== but && owner === of.owner && service === of.service,
			);
		const known = async (tx: Tx, account: AccountId) => {
			const row = await tx.get(accounts, { account });
			if (!row) throw invalid("args", "connections: no such account");
			return row;
		};
		const loose = ({ place, token }: Loose): Loose[] => (token === "" ? [] : [{ place, token }]);
		/** The oldest one left takes over from a default that went. */
		const passOn = async (tx: Tx, gone: AccountRow) => {
			if (!gone.standard) return;
			const [next] = await beside(tx, gone, gone.account);
			if (next) tx.put(accounts, { ...next, standard: true });
		};
		const roomFor = async (tx: Tx, place: PlaceId, owner: PersonId | "") => {
			if ((await all(tx, place)).filter((row) => row.owner === owner && row.added).length >= MOST_ADDED)
				throw invalid("args", "connections: too many services");
		};
		const free = (title: string, others: readonly AccountRow[]) => {
			for (let n = 1; ; n++) {
				const name = n === 1 ? title : `${title} ${n}`;
				if (!others.some((other) => same(other.name, name))) return name;
			}
		};
		return {
			accounts: self.queries(
				accounts,
				{ map: (row) => row, reads: [...(Object.keys({ ...COLUMNS, ...BODY }) as (keyof AccountRow)[])] },
				{
					all: (_all: Record<never, never>) => query(AccountTable).orderBy((row) => row.account),
					ofPlace: ({ place }: { place: PlaceId }) =>
						query(AccountTable)
							.where((row) => eq(row.place, place))
							.orderBy((row) => row.since),
				},
			),
			clients: self.queries(
				clients,
				{ map: (row) => row, reads: ["provider", "person", "token"] },
				{ all: (_all: Record<never, never>) => query(ClientTable).orderBy((row) => row.provider) },
			),
			read: ({ account }, ctx) => self.tx(async (tx) => (await tx.get(accounts, { account })) ?? null, ctx),
			add: ({ added, by, owner, place }, ctx) =>
				self.tx(async (tx) => {
					const { service, title } = added;
					const others = await beside(tx, { place, owner, service });
					if (others[0]) return others[0].account;
					await roomFor(tx, place, owner);
					const account = uuidv7() as AccountId;
					tx.put(accounts, {
						account,
						place,
						owner,
						by,
						service,
						name: title,
						token: "",
						standard: true,
						claimed: true,
						since: epochNow(),
						added,
						rules: {},
						toolRules: {},
					});
					return account;
				}, ctx),
			signedIn: ({ account, added, address, by, owner, place, service, token }, ctx) =>
				self.tx(async (tx) => {
					const others = await beside(tx, { place, owner, service });
					const wanted = account === undefined ? undefined : others.find((row) => row.account === account);
					if (account !== undefined && !wanted) throw invalid("args", "connections: no such account");
					if (wanted?.name && address && !wanted.added && !same(wanted.name, address))
						throw invalid("args", "otherAccount" satisfies SignInProblemKey);
					const old = wanted ?? others.find((row) => address !== "" && same(row.name, address));
					if (old) {
						tx.put(accounts, { ...old, by, token, name: old.added ? old.name : address || old.name });
						return { account: old.account, loose: loose(old) };
					}
					if (added) await roomFor(tx, place, owner);
					const fresh = uuidv7() as AccountId;
					tx.put(accounts, {
						account: fresh,
						place,
						owner,
						by,
						service,
						name: added ? free(added.title, others) : address,
						token,
						standard: others.length === 0,
						claimed: true,
						since: epochNow(),
						added: added ?? null,
						rules: START_RULES[service] ?? {},
						toolRules: {},
					});
					return { account: fresh, loose: [] };
				}, ctx),
			setName: ({ account, name }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(accounts, { account });
					if (row?.name === "") tx.put(accounts, { ...row, name });
					return null;
				}, ctx),
			setRules: ({ account, rules, toolRules }, ctx) =>
				self.tx(async (tx) => {
					const row = await known(tx, account);
					tx.put(accounts, {
						...row,
						rules: { ...row.rules, ...rules },
						toolRules: { ...row.toolRules, ...toolRules },
					});
					return null;
				}, ctx),
			setStandard: ({ account }, ctx) =>
				self.tx(async (tx) => {
					const row = await known(tx, account);
					for (const other of await beside(tx, row, account))
						if (other.standard) tx.put(accounts, { ...other, standard: false });
					tx.put(accounts, { ...row, standard: true });
					return null;
				}, ctx),
			remove: ({ account }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(accounts, { account });
					if (!row) return [];
					await passOn(tx, row);
					tx.delete(accounts, { account });
					return loose(row);
				}, ctx),
			move: ({ account, owner, place, token }, ctx) =>
				self.tx(async (tx) => {
					const row = await known(tx, account);
					const there = await beside(tx, { place, owner, service: row.service }, account);
					if (!row.added && there.some(({ name }) => same(name, row.name)))
						throw invalid("args", "connections: this account is there already");
					await passOn(tx, row);
					const name = row.added ? free(row.added.title, there) : row.name;
					// What agents may ask for is each place's own choice: what sends is off there until someone switches it on.
					const toolRules =
						row.added && owner === ""
							? Object.fromEntries(Object.entries(row.toolRules).filter(([, { rule }]) => rule !== "ask"))
							: row.toolRules;
					tx.put(accounts, { ...row, place, owner, token, name, toolRules, standard: there.length === 0 });
					return loose(row);
				}, ctx),
			takeIn: (rows, ctx) =>
				self.tx(async (tx) => {
					const taken: AccountId[] = [];
					for (const row of rows) {
						if (await tx.get(accounts, { account: row.account })) continue;
						const others = row.claimed ? await beside(tx, row) : [];
						tx.put(accounts, { ...row, standard: row.claimed && others.length === 0 });
						taken.push(row.account);
					}
					return taken;
				}, ctx),
			setClient: (row, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(clients, { provider: row.provider, person: row.person });
					tx.put(clients, row);
					return old ? loose({ place: PERSONAL, token: old.token }) : [];
				}, ctx),
			forgetPerson: ({ person }, ctx) =>
				self.tx(async (tx) => {
					const gone: Loose[] = [];
					for (const row of await all(tx, PERSONAL)) {
						if (row.owner !== person) continue;
						gone.push(...loose(row));
						tx.delete(accounts, { account: row.account });
					}
					for (const provider of PROVIDER_IDS) {
						const own = await tx.get(clients, { provider, person });
						if (!own) continue;
						gone.push(...loose({ place: PERSONAL, token: own.token }));
						tx.delete(clients, { provider, person });
					}
					tx.updateWhere(accounts, (row) => and(eq(row.by, person), eq(row.owner, "")), { by: "" });
					return gone;
				}, ctx),
			clear: ({ place }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(accounts, (row) => eq(row.place, place));
					return null;
				}, ctx),
		};
	});
}

const MOST_ADDED = 30;

/** The thing an account's secret is bound to. */
export const secretThing = (place: PlaceId, personal: ThingId): ThingId => (place === PERSONAL ? personal : place);
