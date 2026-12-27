import {
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	type PersonId,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { OneThing, PersonsRemoved, serveRequestTypes, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows } from "@earendil-works/pi-roam/v1/server/auth";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { type AccountId, KEPT_LINES } from "./activity.ts";
import { Packs } from "./contract.server.ts";
import { ConnectionsKind, Mine, PERSONAL_NAME, PersonalKind } from "./contract.ts";
import { PACKS } from "./packs/files.ts";
import { connectionsPlugin } from "./plugin.ts";
import { ApprovalRequest, ConsentRequest } from "./requests.ts";
import { decide } from "./rules.ts";
import { Accounts, serveAccounts } from "./server/account.ts";
import { Alone, serveAlone } from "./server/alone.ts";
import { Book, PERSONAL, type PlaceId, serveBook } from "./server/book.ts";
import { EARLIER, serveEarlier } from "./server/earlier.ts";
import { Log, serveLog } from "./server/log.ts";
import { appOf, clientOf, managing } from "./server/manage.ts";
import { byHost, packFor, servicesOf } from "./server/packs.ts";
import { copySecret, dropSecrets, Loosened, serveSecrets } from "./server/secret.ts";
import { connectSignIn } from "./server/sign-in.ts";
import { mayEdit, SignIns, serveSignIns } from "./server/sign-ins.ts";

/** What earlier versions named the thing personal accounts hang on. */
const EARLIER_NAME = "Personal connections";
/** The most lines shown at once. */
const SHOWN = 5 * KEPT_LINES;

export default defineFacet((host, facet) => {
	serveRequestTypes(facet, [ApprovalRequest, ConsentRequest]);
	host.serve(Packs, { compose: (table, context) => byHost(table, context, connectionsPlugin.name) });
	facet.contribute(Packs, PACKS);
	serveLog(host);
	serveBook(host);
	serveSecrets(host);
	serveAlone(host);
	serveEarlier(host);
	serveAccounts(host);
	serveSignIns(host);
	contribute(host, connectionsPlugin.id("forget"), (self) => {
		const log = self.get(Log, {});
		const book = self.get(Book, {});
		const loosened = self.get(Loosened, {});
		self.contribute(SessionRemoved, async (session, ctx) => void (await log.forgetSession({ session }, ctx)));
		self.contribute(PersonsRemoved, async (persons, ctx) => {
			for (const person of persons) {
				await loosened.drop(await book.forgetPerson({ person }, ctx), ctx);
				await log.forgetPerson({ person }, ctx);
			}
		});
	});

	contribute(host, connectionsPlugin.id("name"), (self) => {
		const { thing } = self.get(OneThing, { kind: PersonalKind.name });
		const name = async (ctx: Ctx<PiRoamPrincipal>) => {
			const things = await ctx.get(Things, {});
			// A name somebody gave it stays.
			if (thing.value !== "" && (await things.nameOf({ thing: thing.value }, ctx)) === EARLIER_NAME)
				await things.rename({ thing: thing.value, name: PERSONAL_NAME }, ctx);
		};
		self.on(thing, (_now, ctx) => name(ctx));
		self.onLive(name);
	});
	contribute(host, connectionsPlugin.id("sign-in"), (self) => {
		const packs = self.registry(Packs);
		self.contribute(CredentialFlows, [
			connectSignIn(
				clientOf,
				async (account, service, ctx) => {
					const row = await (await ctx.get(Book, {})).read({ account }, ctx);
					return row ? decide({ [service]: row.rules }, service, "send").rule === "ask" : false;
				},
				async (account, ctx) => (await (await ctx.get(Book, {})).read({ account }, ctx))?.added ?? undefined,
				appOf,
				(added) => packFor(packs.value, added),
			),
		]);
	});

	/** Moves an account to another place, its secret first: until it is written down there, the old one counts. */
	const move = async (
		{ account, owner, place, token }: { account: AccountId; owner: PersonId | ""; place: PlaceId; token: string },
		from: PlaceId,
		ctx: Ctx<PiRoamPrincipal>,
	) => {
		const book = await ctx.get(Book, {});
		const copy = token === "" ? "" : await copySecret({ place: from, token }, place, ctx);
		try {
			await dropSecrets(await book.move({ account, owner, place, token: copy }, ctx), ctx);
		} catch (error) {
			if (copy !== "") await dropSecrets([{ place, token: copy }], ctx);
			throw error;
		}
	};

	thingServer(host, ConnectionsKind, {
		values: EARLIER,
		deleted: async (thing, ctx) => {
			await (await ctx.get(Book, {})).clear({ place: thing }, ctx);
			await (await ctx.get(Log, {})).clear({ connections: thing }, ctx);
		},
		implement: ({ caller, self, thing, workspace }) => {
			const person = () => {
				if (caller.kind !== "person") throw forbidden("connections: only a person signs in");
				return caller.person;
			};
			const { accounts, clients, methods, own } = managing(self, { place: thing, workspace, owner: "", person });
			const log = self.get(Log, {});
			return {
				...methods,
				connections: () => accounts.connections,
				shut: () => self.derive([accounts.connections], () => false),
				clients: () => clients(caller.kind === "person" ? caller.person : ""),
				activity: () =>
					self.derive(
						[self.liveQuery(log.lines.ofThing, { connections: thing }, { first: SHOWN })],
						([{ rows }]) => [...rows],
					),
				call: (call, ctx) =>
					accounts.call(
						{
							by: {
								who: caller.kind,
								id: caller.kind === "person" ? caller.person : "",
								session: caller.kind === "agent" ? caller.session : "",
							},
							call,
						},
						ctx,
					),
				skill: (args, ctx) => accounts.skill(args, ctx),
				takeBack: async ({ account }, ctx) => {
					const row = await own(account, ctx);
					if (!row.claimed || row.by !== person())
						throw forbidden("connections: only whoever signed in can take an account back");
					await move({ account, owner: person(), place: PERSONAL, token: row.token }, thing, ctx);
					return null;
				},
			};
		},
	});

	thingServer(host, PersonalKind, {
		implement: ({ caller, self }) => {
			const accounts = self.get(Accounts, { place: PERSONAL });
			const alone = caller.kind === "agent" ? self.get(Alone, { session: caller.session }) : undefined;
			return {
				connections: () =>
					alone
						? self.derive([accounts.connections, alone.person], ([all, person]) =>
								person === "" ? [] : all.filter(({ owner }) => owner === person),
							)
						: constant([]),
				shut: () =>
					alone
						? self.derive(
								[accounts.connections, alone.person, alone.open],
								([all, person, open]) =>
									person === "" && all.some(({ owner }) => owner !== "" && open.includes(owner)),
							)
						: constant(false),
				call: (call, ctx) => {
					if (caller.kind !== "agent") throw forbidden("connections: only an agent calls");
					return accounts.call({ by: { who: "agent", id: "", session: caller.session }, call }, ctx);
				},
				skill: (args, ctx) => accounts.skill(args, ctx),
			};
		},
	});

	host.serve(
		Mine,
		(_params, _principal, { person }, self) => {
			const { accounts, clients, methods, own } = managing(self, {
				place: PERSONAL,
				workspace: "",
				owner: person,
				person: () => person,
			});
			const log = self.get(Log, {});
			return {
				...methods,
				thing: self.derive([self.get(OneThing, { kind: PersonalKind.name }).thing], ([thing]) => thing as never),
				connections: self.derive([accounts.connections], ([all]) => all.filter(({ owner }) => owner === person)),
				clients: clients(person),
				activity: self.derive(
					[self.liveQuery(log.lines.ofOwner, { owner: person }, { first: SHOWN })],
					([{ rows }]) => [...rows],
				),
				services: self.derive([self.registry(Packs)], ([packs]) => servicesOf(packs)),
				signIn: self.get(SignIns, { person }).now,
				seen: async (args, ctx) => (await ctx.get(SignIns, { person })).seen(args, ctx),
				share: async ({ account, thing, workspace }, ctx) => {
					const row = await own(account, ctx);
					if (!(await mayEdit({ person, thing, workspace }, ctx)))
						throw forbidden("connections: you can't share with this place");
					// Others would answer for it there: that is a choice of its own.
					if (row.rules.send === "ask")
						await (await ctx.get(Book, {})).setRules({ account, rules: { send: "never" } }, ctx);
					await move({ account, owner: "", place: thing, token: row.token }, PERSONAL, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
});

const NOT_PERSON = deny("connections: only a person has accounts of their own");
