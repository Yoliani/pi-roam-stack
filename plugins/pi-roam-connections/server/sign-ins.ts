// A person's sign-in, from its start to the account it leaves. It runs here and not on the page: the page it started on
// may be reloaded or closed while the person is at the service.
import {
	type Ctx,
	type FacetHost,
	invalid,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	str,
	union,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type Attempt, AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { callerKey, Gives, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { AccountId } from "../activity.ts";
import { Added } from "../added.ts";
import type { Client } from "../client.ts";
import { Packs } from "../contract.server.ts";
import { CONNECT_FLOW, type ConnectionsId, ConnectionsKind, SignInMethod, SignInNow } from "../contract.ts";
import { connectionsPlugin } from "../plugin.ts";
import { reasonIn, type SignInProblemKey, signInProblemOf } from "../problems.ts";
import { builtIn, type ProviderId, SERVICES, ServiceId } from "../services.ts";
import { Book, PERSONAL, PlaceId, secretThing } from "./book.ts";
import { packFor } from "./packs.ts";
import { PROVIDERS } from "./providers.ts";
import { dropSecrets, personalThing, runsPi } from "./secret.ts";
import type { SignedIn, Wanted } from "./sign-in.ts";

type Context = Ctx<PiRoamPrincipal>;

const AT = { place: PlaceId, workspace: str<WorkspaceId | "">(), service: ServiceId };
const Start = obj({
	...AT,
	owner: str<PersonId | "">(),
	account: opt(AccountId),
	added: opt(Added),
	method: SignInMethod,
	asked: opt(str<RequestId>()),
});

/** Server code only: whoever calls has checked that the person may add an account there. */
export const SignIns = connectionsPlugin.local("persons-sign-in", {
	version: 1,
	params: { person: PersonId },
	members: {
		now: union([SignInNow, nul()]),
		/** Ends the person's sign-in before. */
		start: method(Start, AttemptId),
		/** An account that needed no sign-in. */
		opened: method(obj({ ...AT, account: AccountId })),
		seen: method(obj({ id: str() })),
	},
});

/** How long it goes on, and its result is kept, without a page. */
const KEPT_MS = 15 * 60_000;

/** The page finds the reason in the words. */
export const problem = (key: SignInProblemKey) => invalid("args", key);

/** Keeps the client a sign-in just worked with, so it outlives that sign-in. An Admin of Pi brings it for everyone. */
async function keepClient(provider: ProviderId, client: Client, person: PersonId, ctx: Context): Promise<void> {
	const whose = (await runsPi(person, ctx)) ? "" : person;
	const value = new TextEncoder().encode(JSON.stringify(client));
	try {
		const token = await (await ctx.get(Secrets, {})).put({ thing: await personalThing(ctx), value }, ctx);
		await dropSecrets(await (await ctx.get(Book, {})).setClient({ provider, person: whose, token }, ctx), ctx);
	} finally {
		value.fill(0);
	}
}

/** Whether `person` may still change the connections of a place. */
export async function mayEdit(
	{ person, thing, workspace }: { person: PersonId; thing: ConnectionsId; workspace: WorkspaceId },
	ctx: Context,
): Promise<boolean> {
	const { answers } = await ctx.get(Gives, {
		workspace,
		callerKey: callerKey({ kind: "person", person, name: "" }),
	});
	const there = answers.value[thing];
	return there?.kind === ConnectionsKind.name && there.ticks.includes("edit");
}

interface Going {
	readonly attempt: AttemptId;
	readonly place: PlaceId;
	readonly workspace: WorkspaceId | "";
	readonly owner: PersonId | "";
	readonly sending: boolean;
	readonly asked?: RequestId;
}

/** Takes a finished sign-in's credential, once, and keeps it as an account. */
async function keep(
	{ attempt, owner, place, sending, workspace }: Going,
	person: PersonId,
	/** The actions of a service that send, where its pack says so. */
	sendTools: (added: Added) => string[],
	ctx: Context,
): Promise<AccountId> {
	if (place !== PERSONAL && !(workspace && (await mayEdit({ person, thing: place, workspace }, ctx))))
		throw problem("noEdit");
	const book = await ctx.get(Book, {});
	const thing = secretThing(place, await personalThing(ctx));
	const { metadata, token } = await saveSignInCredential(
		{ person, attempt, flow: CONNECT_FLOW, thing, binding: "thing" },
		async (given) => {
			const { brought, credential, wanted } = given as unknown as SignedIn;
			const known = builtIn(wanted.service);
			const address =
				known && "access" in credential
					? await PROVIDERS[SERVICES[known].provider].account(known, credential.access, ctx.abortSignal)
					: "";
			// Without it nobody could tell two accounts apart.
			if (known && address === "") throw problem("noAddress");
			const client = brought && "client" in credential ? credential.client : undefined;
			return { value: credential, metadata: { address, client, wanted } };
		},
		ctx,
	);
	const { address, client, wanted } = metadata;
	const { account, added, service } = wanted;
	let kept: Awaited<ReturnType<typeof book.signedIn>>;
	try {
		if (wanted.person !== person) throw invalid("args", "connections: no such sign-in");
		const at = { place, owner, by: person, service, address, token };
		kept = await book.signedIn({ ...at, ...(account ? { account } : added ? { added } : {}) }, ctx);
	} catch (error) {
		await dropSecrets([{ place, token }], ctx);
		throw error;
	}
	await dropSecrets(kept.loose, ctx);
	const known = builtIn(service);
	if (known && client) await keepClient(SERVICES[known].provider, client, person, ctx);
	if (sending) {
		const row = await book.read({ account: kept.account }, ctx);
		const ask = { rule: "ask", mark: "" } as const;
		const toolRules = Object.fromEntries((row?.added ? sendTools(row.added) : []).map((tool) => [tool, ask]));
		await book.setRules({ account: kept.account, ...(known ? { rules: { send: "ask" } } : { toolRules }) }, ctx);
	}
	return kept.account;
}

export function serveSignIns(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SignIns,
		({ person }, self) => {
			const { attempt } = self.get(CredentialSignIns, { person });
			const now = self.writable<SignInNow | null>(null);
			const packs = self.registry(Packs);
			const runtime = self.registry(ServerRuntime);
			/**
			 * Answers the agent's request the person started from, as that person and with their right alone: the agent goes
			 * on although no page shows the card any more. Whether it took the answer.
			 */
			const answer = (request: RequestId, account: AccountId, ctx: Context) =>
				runtime.value.host
					.root(
						async (as) => {
							const held = await as.get(Request, { request });
							if (!held.answer) return false;
							await held.answer({ answer: { account } }, as);
							return true;
						},
						ctx,
						{ principal: { kind: "person", person, name: "" } },
					)
					.catch(() => false);
			const sendTools = (added: Added) =>
				Object.entries(packFor(packs.value, added)?.rest?.actions ?? {}).flatMap(([name, { group }]) =>
					group === "send" ? [name] : [],
				);
			const live = Promise.withResolvers<Context>();
			self.onLive(async (ctx) => {
				live.resolve(ctx);
				await untilAborted(ctx);
			});
			/** The one being followed: gone the moment it ends, so it is finished once. */
			let going: Going | undefined;
			const end = (id: AttemptId, with_: Partial<SignInNow> | null) => {
				if (now.value?.id === id) now.set(with_ && { ...now.value, ...with_ });
			};
			const follow = (seen: Attempt | null) => {
				if (!going) return;
				const mine = going;
				const id = mine.attempt;
				if (seen?.attempt === id && seen.status === "working") return;
				going = undefined;
				// Cancelled, or another one took its turn.
				if (seen?.attempt !== id) return end(id, null);
				if (seen.status === "ended") {
					const { said } = seen.failure;
					const why = signInProblemOf(said.kind === "theirs" ? said.text : "");
					return end(id, why === "stopped" ? null : { status: "failed", why });
				}
				void live.promise
					.then(async (ctx) => {
						const account = await keep(mine, person, sendTools, ctx);
						// The card says how it ended then, and nothing else has to.
						const told = mine.asked !== undefined && (await answer(mine.asked, account, ctx));
						return told ? null : { status: "done" as const, account };
					})
					.then(
						(how) => end(id, how),
						(error: unknown) =>
							end(id, { status: "failed", why: reasonIn(error instanceof Error ? error.message : "") }),
					);
			};
			self.on(attempt, ({ value }) => follow(value));
			const placed = ({ place, workspace }: Pick<Going, "place" | "workspace">) =>
				place === PERSONAL ? ({ thing: "", workspace: "" } as const) : { thing: place, workspace };
			return {
				now: self.derive([now], ([one]) => one),
				start: async ({ account, added, asked, method, owner, place, service, workspace }, ctx) => {
					const wanted: Wanted = { service, person, ...(account ? { account } : {}), ...(added ? { added } : {}) };
					const id = await (await ctx.get(CredentialSignIns, { person })).start(
						{
							flow: CONNECT_FLOW,
							method,
							thing: secretThing(place, await personalThing(ctx)),
							target: { key: account ?? service, value: JSON.stringify(wanted) },
						},
						ctx,
					);
					const sending = method === "send";
					going = { attempt: id, place, workspace, owner, sending, ...(asked ? { asked } : {}) };
					now.set({
						id,
						...placed({ place, workspace }),
						service,
						...(account ? { account } : {}),
						again: account !== undefined,
						sending,
						...(asked ? { asked } : {}),
						...(added ? { added } : {}),
						status: "working",
					});
					follow(attempt.value);
					return id;
				},
				opened: async ({ account, place, service, workspace }) => {
					const at = placed({ place, workspace });
					now.set({ id: account, ...at, service, account, again: false, sending: false, status: "done" });
					return null;
				},
				seen: async ({ id }) => {
					if (now.value?.id === id && now.value.status !== "working") now.set(null);
					return null;
				},
			};
		},
		{ linger: KEPT_MS },
	);
}
