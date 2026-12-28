// What a page case has happen on GitHub, in the test's process.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { Happened, Looked } from "../events.ts";
import { Listeners } from "../github.ts";
import type { AutomationId } from "../own.ts";
import { AutomationStore } from "../store.ts";

/** What is there when an automation is set. */
export async function there(trouble: Looked["trouble"]): Promise<void> {
	Object.assign((globalThis as unknown as { automationsTestGitHub: object }).automationsTestGitHub, {
		now: { happened: [], trouble },
	});
}

/** Pull requests looks once, as its loop does, for all that is wanted. */
export async function hear(happened: readonly Happened[], trouble: Looked["trouble"] = null): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const listeners = await ctx.get(Listeners, {});
		for (const each of await listeners.wanted({}, ctx))
			await listeners.looked({ ...each, looked: { happened: [...happened], trouble } }, ctx);
	}, context);
}

export async function halt(automation: AutomationId, why: "often"): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(AutomationStore, {})).halt({ automation, why }, ctx),
		context,
	);
}
