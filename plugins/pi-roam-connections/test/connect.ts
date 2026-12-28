// Connecting as a person does it: press Connect, give the client's file if asked, allow it on Google's page.
import assert from "node:assert/strict";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type RequestId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type Attempt, CredentialSignIn } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import type { AccountId } from "../activity.ts";
import { type ConnectionsId, ConnectionsKind, Mine, type SignInMethod } from "../contract.ts";
import type { ServiceId } from "../services.ts";
import { CLIENT, clientFile, type FakeGoogle } from "./fake-google.ts";

type Working = Extract<Attempt, { status: "working" }>;

/** Answers what a sign-in asks until it is over: nothing when Pi kept the account by itself, or why it didn't. */
export async function follow(
	attempt: string,
	answer: (step: Working) => Promise<unknown>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string | undefined> {
	const sign = await ctx.get(CredentialSignIn, {});
	const { signIn } = await ctx.get(Mine, {});
	await until(sign.attempt, (one) => one?.attempt === attempt, within("the sign-in", ctx));
	const seen = new Set<string>();
	for (;;) {
		const step = await until(
			sign.attempt,
			(one) =>
				one?.attempt !== attempt ||
				one.status !== "working" ||
				(one.prompt !== null && !seen.has(one.prompt.prompt)),
			within("the sign-in's next step", ctx),
		);
		if (step?.attempt !== attempt || step.status !== "working") break;
		seen.add(step.prompt!.prompt);
		await answer(step);
	}
	const over = await until(
		signIn,
		(one) => one?.id !== attempt || one.status !== "working",
		within("the sign-in's end", ctx),
	);
	return over?.id === attempt && over.status === "failed" ? (over.why ?? "unfinished") : undefined;
}

/** Whose sign-in: into the shared list of the place, or `mine`, among the person's own. */
export type On = {
	readonly who?: PagePerson;
	readonly mine?: boolean;
	readonly account?: AccountId;
	/** Leaves a new account with the rules it starts with. Else reading is set to Allow, which most tests aren't about. */
	readonly asItStarts?: boolean;
	/** The agent's request it is started from. */
	readonly asked?: RequestId;
};
type Setup = { google: FakeGoogle; owner: PagePerson; place: WorkspaceId; t: TestServer; thing: ConnectionsId };

export function connecting(now: () => Setup) {
	async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
		return (await now().t.client(who, context)).root(fn, context);
	}
	const edit = async (ctx: Ctx<PiRoamPrincipal>) => {
		const held = withTicks(
			await ctx.get(ConnectionsKind.contract, { workspace: now().place, thing: now().thing }),
			"edit",
		);
		assert.ok(held);
		return held;
	};
	const statusIs = (service: ServiceId, status: string) =>
		as(now().owner, async (ctx) => {
			const all = await until(
				(await edit(ctx)).connections,
				(all) => {
					const found = all.filter((one) => one.service === service);
					// An added service stays there without a sign-in, a built-in one doesn't.
					return found.some((one) => one.status === status) || (status === "off" && found.length === 0);
				},
				within(`${service} ${status}`, ctx),
			);
			return all.find((one) => one.service === service && one.status === status)!;
		});

	/** Presses Connect, gives the client's file if asked, and allows it on Google's page. */
	async function connect(
		service: ServiceId,
		secret = CLIENT.secret,
		state?: string,
		method: SignInMethod = "page",
		{ account, asItStarts = false, asked: from, mine, who = now().owner }: On = {},
	) {
		// A Pi started for the first time makes its vault a moment later.
		await now().t.host.root(async (ctx) => {
			const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
			await until(vault.thing, (id) => id !== "", within("the vault", ctx));
		}, context);
		const asked: string[] = [];
		const there = () =>
			as(who, async (ctx) => {
				const { connections } = mine ? await ctx.get(Mine, {}) : await edit(ctx);
				return connections.value.map(({ account }) => account);
			});
		const before = new Set(await there());
		const failure = await as(who, async (ctx) => {
			const held = mine ? await ctx.get(Mine, {}) : await edit(ctx);
			const sign = await ctx.get(CredentialSignIn, {});
			const attempt = await held.startSignIn(
				{ service, method, ...(account ? { account } : {}), ...(from ? { asked: from } : {}) },
				ctx,
			);
			let stray = false;
			const why = await follow(
				attempt,
				async (step) => {
					const prompt = step.prompt!;
					asked.push(prompt.type);
					if (prompt.type === "secret")
						await sign.answer({ prompt: prompt.prompt, value: clientFile(secret) }, ctx);
					else {
						const found = JSON.stringify(step).match(/https:\/\/accounts\.google\.com[^"\\]+/);
						assert.ok(found, "the address to open");
						const page = await now().google.allow(found[0], state);
						if (state !== undefined) {
							assert.equal(page.status, 404, "a return that isn't this sign-in's");
							await sign.cancel({ attempt }, ctx);
							stray = true;
						}
					}
				},
				ctx,
			);
			return stray ? "stray" : why;
		});
		if (failure === undefined && !asItStarts)
			await as(who, async (ctx) => {
				const held = mine ? await ctx.get(Mine, {}) : await edit(ctx);
				const { signIn } = await ctx.get(Mine, {});
				const fresh = signIn.value?.account;
				if (fresh && !before.has(fresh)) await held.setRule({ account: fresh, kind: "read", rule: "allow" }, ctx);
			});
		return { asked, failure };
	}

	return { as, connect, edit, statusIs };
}
