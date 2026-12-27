// Where the sign-ins themselves are: in Pi's Secrets, each bound to the thing its account belongs to.
import {
	arr,
	type Ctx,
	type FacetHost,
	method,
	nul,
	type PersonId,
	type PiRoamPrincipal,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { PersonalKind } from "../contract.ts";
import { connectionsPlugin } from "../plugin.ts";
import { Loose, type PlaceId, secretThing } from "./book.ts";

type Context = Ctx<PiRoamPrincipal>;

/** The thing all personal sign-ins are bound to. A Pi started for the first time makes it a moment later. */
export async function personalThing(ctx: Context): Promise<ThingId> {
	const { thing } = await ctx.get(OneThing, { kind: PersonalKind.name });
	return thing.value || (await until(thing, (id) => id !== "", ctx));
}

export async function dropSecrets(loose: readonly Loose[], ctx: Context): Promise<void> {
	if (loose.length === 0) return;
	const secrets = await ctx.get(Secrets, {});
	const personal = await personalThing(ctx);
	for (const { place, token } of loose) await secrets.remove({ thing: secretThing(place, personal), token }, ctx);
}

/** The same for who has no context of a call: a person's leaving. */
export const Loosened = connectionsPlugin.local("loosened", {
	version: 1,
	params: {},
	members: { drop: method(arr(Loose), nul()) },
});
export function serveSecrets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Loosened, () => ({
		drop: async (loose, ctx) => {
			await dropSecrets(loose, ctx);
			return null;
		},
	}));
}

/** A copy of a secret bound to another place. The old one is still there: drop it once the new one is written down. */
export async function copySecret({ place, token }: Loose, to: PlaceId, ctx: Context): Promise<string> {
	const secrets = await ctx.get(Secrets, {});
	const personal = await personalThing(ctx);
	const value = await withSecret(
		secrets,
		{ thing: secretThing(place, personal), token },
		(bytes) => Uint8Array.from(bytes),
		ctx,
	);
	try {
		return await secrets.put({ thing: secretThing(to, personal), value }, ctx);
	} finally {
		value.fill(0);
	}
}

/** Whether `person` is one of the whole Pi's Admins, or its owner. */
export async function runsPi(person: PersonId, ctx: Context): Promise<boolean> {
	const pi = await (await ctx.get(Things, {})).pi({}, ctx);
	const { answers } = await ctx.get(Gives, {
		workspace: pi,
		callerKey: callerKey({ kind: "person", person, name: "" }),
	});
	return answers.value[pi]?.ticks.includes("share") ?? false;
}
