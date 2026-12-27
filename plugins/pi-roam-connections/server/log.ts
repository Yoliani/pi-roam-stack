// The log's store: one row per call. While a call is open its row also says which call it is, so an answer counts for
// that call alone; that goes once the call is over.
import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	lt,
	method,
	nul,
	obj,
	opt,
	or,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { AccountId, CallId, KEPT_DAYS, KEPT_LINES, Line, Outcome, type Who } from "../activity.ts";
import type { ConnectionsId } from "../contract.ts";
import { connectionsPlugin } from "../plugin.ts";
import { DecidedBy, Rule } from "../rules.ts";

const COLUMNS = {
	line: CallId,
	at: EpochMs,
	who: str<Who>(),
	id: str(),
	session: str(),
	service: str(),
	tool: str(),
	kind: str(),
	rule: str<Rule>(),
	by: str<DecidedBy>(),
	outcome: str<Outcome>(),
	connections: str<ConnectionsId>(),
	/** A fingerprint of the call, and of the mail it sends; `""` once it is over, except for a mail that may be out. */
	call: str(),
	/** Whether a person said yes to it. */
	approved: bool(),
};
const OpenLine = obj({ ...COLUMNS, account: str<AccountId | "">(), owner: str<PersonId | "">() });
export type OpenLine = Static<typeof OpenLine>;

export const Log = connectionsPlugin.local("log", {
	version: 1,
	params: {},
	members: {
		/** A place's lines, or those about a person's own accounts, the newest first. */
		lines: queries(Line, {
			ofThing: obj({ connections: str<ConnectionsId>() }),
			ofOwner: obj({ owner: PersonId }),
		}),
		read: method(obj({ line: CallId }), union([OpenLine, nul()])),
		begin: method(OpenLine),
		/** Moves an open line on, only from `from`: whether it did. */
		move: method(
			obj({
				line: CallId,
				from: Outcome,
				to: Outcome,
				rule: opt(Rule),
				by: opt(DecidedBy),
				approved: opt(bool()),
			}),
			bool(),
		),
		/** Calls to personal accounts that wait for an answer. */
		waiting: method(obj({}), arr(obj({ line: CallId, session: str(), owner: str<PersonId | "">() }))),
		clear: method(obj({ connections: str<ConnectionsId>() })),
		/** Says whose account a service's lines are about, those from before accounts too. */
		assign: method(
			obj({
				connections: str<ConnectionsId>(),
				service: str(),
				/** The account they named until now. */
				from: str<AccountId | "">(),
				to: str<ConnectionsId>(),
				account: AccountId,
				owner: str<PersonId | "">(),
			}),
		),
		forgetAccount: method(obj({ account: AccountId })),
		/** A session deleted for good: its lines stay, without saying which it was. */
		forgetSession: method(obj({ session: str() })),
		/** A person removed from Pi: the lines about their own accounts go, the others stop naming them. */
		forgetPerson: method(obj({ person: PersonId })),
	},
});

const LinesV1 = connectionsPlugin.table("log-lines", {
	version: 1,
	columns: COLUMNS,
	key: ["line"],
	indexes: {
		by_service: ["connections", "service", "at"],
		by_connections: ["connections", "at"],
		by_session: ["session"],
	},
});
const Lines = evolveTable(LinesV1, (t) =>
	t
		.add("account", str<AccountId | "">({ default: "" }))
		.add("owner", str<PersonId | "">({ default: "" }))
		.index("by_account", ["account", "at", "line"])
		.index("by_owner", ["owner", "at", "line"]),
);

/** The call alone, out of a mail's fingerprint (`calls.ts`). */
const markOf = (call: string) => call.split(".")[0] ?? "";
const OPEN: ReadonlySet<Outcome> = new Set(["asked", "running", "service"]);
const DAY = 24 * 60 * 60 * 1000;
/** How many waiting calls are taken up again after a restart. */
const MOST_WAITING = 200;
/** How many lines come in before the oldest over the limit go. */
const SLACK = 50;

export function serveLog(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Log, (_params, self) => {
		const lines = self.table(Lines);
		let since = SLACK;
		return {
			lines: self.queries(
				lines,
				{
					map: ({ approved: _approved, call: _call, connections: _connections, owner: _owner, ...line }) => line,
					reads: [
						"line",
						"at",
						"who",
						"id",
						"session",
						"service",
						"account",
						"tool",
						"kind",
						"rule",
						"by",
						"outcome",
					],
				},
				{
					ofThing: ({ connections }: { connections: ConnectionsId }) =>
						query(Lines)
							.where((row) => and(eq(row.connections, connections), eq(row.owner, "")))
							.orderBy((row) => row.at, "desc"),
					ofOwner: ({ owner }: { owner: PersonId }) =>
						query(Lines)
							.where((row) => eq(row.owner, owner))
							.orderBy((row) => row.at, "desc"),
				},
			),
			read: ({ line }, ctx) => self.tx(async (tx) => (await tx.get(lines, { line })) ?? null, ctx),
			begin: (row, ctx) =>
				self.tx(async (tx) => {
					const { account, connections } = row;
					const old = (epochNow() - KEPT_DAYS * DAY) as EpochMs;
					tx.deleteWhere(lines, (one) => and(eq(one.connections, connections), lt(one.at, old)));
					if (++since > SLACK) {
						since = 0;
						const kept = await tx.page(
							lines,
							query(Lines)
								.where((one) => and(eq(one.connections, connections), eq(one.account, account)))
								.orderBy((one) => one.at, "desc"),
							KEPT_LINES,
						);
						const last = kept.items.length === KEPT_LINES ? kept.items.at(-1) : undefined;
						if (last)
							tx.deleteWhere(lines, (one) =>
								and(eq(one.connections, connections), eq(one.account, account), lt(one.at, last.at)),
							);
					}
					tx.put(lines, row);
					return null;
				}, ctx),
			move: ({ from, line, to, ...set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(lines, { line });
					if (row?.outcome !== from) return false;
					// A mail that went out, or may have: the same call coming again is known, and doesn't send it twice.
					const sent = row.kind === "send" && (to === "done" || to === "unclear");
					tx.put(lines, {
						...row,
						...set,
						outcome: to,
						call: OPEN.has(to) ? row.call : sent ? markOf(row.call) : "",
					});
					return true;
				}, ctx),
			waiting: (_args, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						lines,
						query(Lines)
							.where((row) => and(gt(row.owner, ""), or(eq(row.outcome, "asked"), eq(row.outcome, "service"))))
							.orderBy((row) => row.at, "desc"),
						MOST_WAITING,
					);
					return items.map(({ line, owner, session }) => ({ line, owner, session }));
				}, ctx),
			clear: ({ connections }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(lines, (row) => eq(row.connections, connections));
					return null;
				}, ctx),
			assign: ({ account, connections, from, owner, service, to }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(
						lines,
						(row) => and(eq(row.connections, connections), eq(row.service, service), eq(row.account, from)),
						{ account, owner, connections: to },
					);
					return null;
				}, ctx),
			forgetAccount: ({ account }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(lines, (row) => eq(row.account, account));
					return null;
				}, ctx),
			forgetSession: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(lines, (row) => eq(row.session, session), { session: "" });
					return null;
				}, ctx),
			forgetPerson: ({ person }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(lines, (row) => eq(row.owner, person));
					tx.updateWhere(lines, (row) => and(eq(row.who, "person"), eq(row.id, person)), { id: "" });
					return null;
				}, ctx),
		};
	});
}
