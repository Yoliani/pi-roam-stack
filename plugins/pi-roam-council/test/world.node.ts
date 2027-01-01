// What a page test does in the test's process, on the case's server: the scripted models, councils, and what the store
// has of them.
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { caseServer, ids } from "@earendil-works/pi-roam/v1/testing";
import { type CouncilId, CouncilKind, type DiscussionId, type Setup } from "../contract.ts";
import { councilPlugin } from "../plugin.ts";
import { type Rule, ScriptedProvider } from "./models/contract.ts";

/** Makes the models, which answer by `rules`. */
export async function models(workspace: WorkspaceId, person: PersonId, rules: readonly Rule[]) {
	const folder = await mkdtemp(join(caseServer().dataDir, "council-models-"));
	await writeFile(join(folder, "rules.json"), JSON.stringify(rules));
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const made = { workspace, name: "Scripted", input: { folder }, by };
		const { thing } = await makeThing(await ctx.get(Things, {}), ScriptedProvider, made, ctx);
		return { provider: thing as ProviderId, folder };
	}, context);
}

/** A council `person` made; `null`: somebody else did. */
export async function council(
	workspace: WorkspaceId,
	person: PersonId | null,
	provider: ProviderId,
	setup: Partial<Setup> = {},
): Promise<CouncilId> {
	return caseServer().host.root(async (ctx) => {
		const seat = (id: string, role = "") => ({
			model: { provider, model: ids.model(id), thinking: "off" as const },
			role,
		});
		const input: Setup = {
			members: [seat("larch", "Look for what can go wrong"), seat("heron"), seat("quartz")],
			chair: { kind: "member", member: 0 },
			rounds: 2,
			waitSeconds: 60,
			...setup,
		};
		const by =
			person === null
				? ({ kind: "plugin", plugin: councilPlugin.name } as const)
				: ({ kind: "person", person } as const);
		const made = { workspace, name: "Elders", input, by };
		return (await makeThing(await ctx.get(Things, {}), CouncilKind, made, ctx)).thing;
	}, context);
}

export async function setupOf(workspace: WorkspaceId, thing: CouncilId): Promise<Setup> {
	return caseServer().host.root(
		async (ctx) => (await ctx.get(CouncilKind.contract, { workspace, thing })).setup!.value,
		context,
	);
}

export async function discussionsOf(workspace: WorkspaceId, thing: CouncilId) {
	return caseServer().host.root(
		async (ctx) => (await (await ctx.get(CouncilKind.contract, { workspace, thing })).discussions!({}, ctx)).rows,
		context,
	);
}

export async function put(workspace: WorkspaceId, thing: CouncilId, question: string): Promise<DiscussionId> {
	return caseServer().host.root(
		async (ctx) =>
			(await (await ctx.get(CouncilKind.contract, { workspace, thing })).put!({ question }, ctx)).discussion,
		context,
	);
}

export async function removeThing(thing: string): Promise<void> {
	await caseServer().host.root(
		async (ctx) => void (await (await ctx.get(Things, {})).remove({ thing: thing as never }, ctx)),
		context,
	);
}

export async function stop(workspace: WorkspaceId, thing: CouncilId, discussion: DiscussionId): Promise<void> {
	await caseServer().host.root(
		async (ctx) =>
			void (await (
				await ctx.get(CouncilKind.contract, { workspace, thing })
			).stop!({ discussion }, ctx)),
		context,
	);
}
