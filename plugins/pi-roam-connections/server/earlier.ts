// What a version without accounts kept: one sign-in per service, on a connections thing everybody there could use. Each
// becomes a personal account, but only where there is no doubt whose it is; otherwise it stays off.
import { createHash } from "node:crypto";
import {
	AllPeople,
	arr,
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	type Host,
	map,
	method,
	nul,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	str,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { AccountId } from "../activity.ts";
import { AddedV1 } from "../added.ts";
import { type ConnectionsId, ConnectionsKind } from "../contract.ts";
import { connectionsPlugin } from "../plugin.ts";
import { Rules, START_RULES, ToolRules } from "../rules.ts";
import { PROVIDER_IDS, SERVICE_IDS } from "../services.ts";
import { type AccountRow, Book, type Loose, PERSONAL } from "./book.ts";
import { Log } from "./log.ts";
import { copySecret, dropSecrets, runsPi } from "./secret.ts";

type Context = Ctx<PiRoamPrincipal>;
type ServerHost = Pick<Host<PiRoamPrincipal>, "root">;

/** The Secrets token of each service, and of each provider's client (`client.google`). */
export const SignIns = connectionsPlugin.thingValue(ConnectionsKind, "sign-ins", {
	version: 1,
	schema: map(str()),
	empty: {},
});
export const RuleBook = connectionsPlugin.thingValue(ConnectionsKind, "rules", {
	version: 1,
	schema: Rules,
	empty: START_RULES,
});
const AddedBook = connectionsPlugin.thingValue(ConnectionsKind, "added", {
	version: 1,
	schema: arr(AddedV1),
	empty: [],
});
const ToolBook = connectionsPlugin.thingValue(ConnectionsKind, "tool-rules", {
	version: 1,
	schema: ToolRules,
	empty: {},
});
export const EARLIER = [SignIns, RuleBook, AddedBook, ToolBook];

export const Earlier = connectionsPlugin.local("earlier", {
	version: 1,
	params: { thing: str<ConnectionsId>() },
	members: { takeIn: method(obj({}), nul()) },
});

/** The same each time, so a pass that was cut short goes on where it was. */
const idOf = (thing: ConnectionsId, service: string) =>
	`earlier-${createHash("sha256")
		.update(JSON.stringify([thing, service]))
		.digest("hex")
		.slice(0, 32)}` as AccountId;

/**
 * Who surely signed in on `thing`: the only person of this Pi, if nothing there tells of another one. With others around,
 * any of them who could edit the thing may have done it.
 */
async function ownerOf(host: ServerHost, thing: ConnectionsId, ctx: Context): Promise<PersonId | ""> {
	const reader = await (await ctx.get(Things, {})).owner({}, ctx);
	// The whole list is there for Pi's owners alone, so it is read as the owner of this machine.
	const persons = await host.root(
		async (as) => (await until((await as.get(AllPeople, {})).list, () => true, as)).rows.map(({ person }) => person),
		ctx,
		{ principal: { kind: "person", person: reader, name: "" } },
	);
	const [person, ...others] = persons;
	if (person === undefined || others.length > 0) return "";
	const lines = await (await ctx.get(Log, {})).lines.ofThing.page({ connections: thing }, 1000, ctx);
	return lines.items.some(({ id, who }) => who === "person" && id !== person) ? "" : person;
}

export function serveEarlier(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Earlier, ({ thing }, self) => {
		const runtime = self.registry(ServerRuntime);
		const signIns = SignIns.at(self, thing);
		const rules = RuleBook.at(self, thing);
		const added = AddedBook.at(self, thing);
		const toolRules = ToolBook.at(self, thing);
		const pass = async (ctx: Context) => {
			const tokens = signIns.value.value;
			const services = [
				...SERVICE_IDS.filter((service) => tokens[service]),
				...added.value.value.map(({ service }) => service),
			];
			const clients = PROVIDER_IDS.filter((provider) => tokens[`client.${provider}`]);
			if (services.length === 0 && clients.length === 0) return;
			const book = await ctx.get(Book, {});
			const log = await ctx.get(Log, {});
			const owner = await ownerOf(runtime.value.host, thing, ctx);
			const place = owner === "" ? thing : PERSONAL;
			const old: Loose[] = [];
			const dropped = (token: string) => old.push({ place: thing, token });
			for (const service of services) {
				const account = idOf(thing, service);
				const token = tokens[service] ?? "";
				if (!(await book.read({ account }, ctx))) {
					const one = added.value.value.find((other) => other.service === service) ?? null;
					const row: AccountRow = {
						account,
						place,
						owner,
						by: owner,
						service,
						name: one?.title ?? "",
						token: owner === "" || token === "" ? token : await copySecret({ place: thing, token }, place, ctx),
						standard: false,
						claimed: owner !== "",
						since: epochNow(),
						added: one,
						rules: rules.value.value[service] ?? {},
						toolRules: toolRules.value.value[service] ?? {},
					};
					await book.takeIn([row], ctx);
				}
				if (owner !== "" && token !== "") dropped(token);
				await log.assign({ connections: thing, service, from: "", to: thing, account, owner }, ctx);
			}
			for (const provider of clients) {
				const token = tokens[`client.${provider}`] ?? "";
				dropped(token);
				// Nobody knows whose it is: whoever signs in next brings theirs.
				if (owner === "") continue;
				const person = (await runsPi(owner, ctx)) ? "" : owner;
				const known = (await book.clients.all.page({}, 1000, ctx)).items;
				if (known.some((one) => one.provider === provider && one.person === person)) continue;
				const client = await copySecret({ place: thing, token }, PERSONAL, ctx);
				await dropSecrets(await book.setClient({ provider, person, token: client }, ctx), ctx);
			}
			await signIns.update(() => ({}), ctx);
			await added.update(() => [], ctx);
			await toolRules.update(() => ({}), ctx);
			await dropSecrets(old, ctx);
		};
		let last: Promise<void> = Promise.resolve();
		return {
			takeIn: async (_args, ctx) => {
				const mine = last.catch(() => undefined).then(() => pass(ctx));
				last = mine;
				await mine;
				return null;
			},
		};
	});
	// Once at the start for those in Pi itself; the others are taken in when somebody opens them.
	contribute(host, connectionsPlugin.id("take-in"), (self) => {
		self.onLive(async (ctx) => {
			const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
			const listed = await ctx.get(ThingsList, { workspace, kind: ConnectionsKind.name, from: "here" });
			for (const { thing } of (await until(listed.list, () => true, ctx)).rows)
				await (await ctx.get(Earlier, { thing: thing as ConnectionsId })).takeIn({}, ctx);
		});
		return {};
	});
}
