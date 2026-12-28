// What a page case has a command come to, in the test's process.
import { BACKGROUND_CONTEXT as context, epochNow, type PersonId } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { AutomationId, RunWhy } from "../own.ts";
import { AutomationStore } from "../store.ts";

/** A run of `automation` whose command ended with `exit`; or `why` it could not be run. */
export async function checked(automation: AutomationId, exit: number | null, why?: RunWhy): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(AutomationStore, {});
		const run = await store.claimNow({ automation, now: epochNow() }, ctx);
		await store.checking({ run, now: epochNow() }, ctx);
		if (why !== undefined) return void (await store.missed({ run, why, detail: "/work", now: epochNow() }, ctx));
		const result = { exit, timedOut: exit === null, seconds: 3 };
		if (!(await store.checked({ run, result, output: "", now: epochNow() }, ctx))) return;
		const end = { why: "", detail: "", answer: "", model: "m", pause: "" } as const;
		await store.end({ run, state: "done", ...end, now: epochNow() }, ctx);
	}, context);
}

/** The commands of `person`'s automations. */
export async function commandsOf(person: PersonId) {
	return caseServer().host.root(async (ctx) => {
		const store = await ctx.get(AutomationStore, {});
		return (await store.ofOwner({ owner: { kind: "person", person } }, ctx)).map(({ command }) => command ?? null);
	}, context);
}
