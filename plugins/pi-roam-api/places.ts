// Projects, sessions, machines and models as a key's maker reaches them, narrowed to the key's projects. Every read here
// runs as that person, so Pi's own rules decide; what the key or the person may not see is answered as if it weren't
// there.

import {
	type Ctx,
	isChordError,
	Locate,
	NOT_ASKED,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	RolePlaces,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Machines } from "@earendil-works/pi-roam/v1/environments";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { KeyRow } from "./own.ts";
import { Refusal } from "./refusal.ts";

type Root = Ctx<PiRoamPrincipal>;

/** One look at a list that is sent only while followed. */
async function look<T>(
	list: { watch(ctx: Root): Promise<{ readonly value: T; stop(): Promise<unknown> }> },
	ctx: Root,
) {
	const watch = await list.watch(ctx);
	await watch.stop();
	return watch.value;
}

/** `asked`, or `undefined` where Pi doesn't let the person in: told apart from nothing by nobody. */
async function letIn<T>(asked: Promise<T>): Promise<T | undefined> {
	try {
		return await asked;
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/** The places of kind `kind` where the person has a role. */
async function placesOf(kind: string, activity: boolean, ctx: Root) {
	const asked = { under: PI_WORKSPACE, kind, containers: false, makes: "", activity };
	const places = await letIn(ctx.get(RolePlaces, asked));
	return places === undefined ? [] : (await look(places.list, ctx)).rows;
}

/**
 * The part of `path`, a place's from Pi down to itself, that is `key`'s to know: from the first of its projects on.
 * `undefined` where none is on it. Only this part may go into an answer or decide one.
 */
function reach<P extends { readonly workspace: WorkspaceId }>(
	{ projects }: KeyRow,
	path: readonly P[],
): readonly P[] | undefined {
	if (projects === null) return path;
	const from = path.findIndex(({ workspace }) => projects.includes(workspace));
	return from < 0 ? undefined : path.slice(from);
}

/** The projects `key` reaches, by name. */
export async function projectsOf(key: KeyRow, ctx: Root) {
	const rows = await placesOf(Project.name, false, ctx);
	return rows
		.flatMap(({ workspace, name, path }) => {
			const known = reach(key, path);
			return known === undefined ? [] : [{ id: workspace, name, path: known.map((each) => each.name) }];
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Refuses a project `key` doesn't reach. */
export async function checkProject(key: KeyRow, project: WorkspaceId, ctx: Root): Promise<void> {
	if ((await pathOf(key, project, ctx))?.at(-1)?.kind !== Project.name)
		throw new Refusal("not_found", "No such project.");
}

/** `key`'s part of the path down to `workspace` (`reach`); `undefined` where it or its person can't be. */
async function pathOf(key: KeyRow, workspace: WorkspaceId, ctx: Root) {
	const place = await letIn(ctx.get(Locate, { workspace, ...NOT_ASKED }));
	if (place === undefined) return undefined;
	const answer = await until(place.located, (now) => now !== undefined, ctx);
	return answer.kind === "ready" && answer.path.at(-1)?.present === true ? reach(key, answer.path) : undefined;
}

/** How a listed session stands, in the API's words; no session of Pi says `needs-you` yet. */
const STATE = { working: "working", "needs-you": "idle", failed: "failed", none: "idle" } as const;

/** The newest `limit` sessions `key` reaches, those of `project` or in `state` alone when asked. */
export async function sessionsOf(
	key: KeyRow,
	{ project, state, limit }: { readonly project?: string; readonly state?: string; readonly limit: number },
	ctx: Root,
) {
	const [rows, projects] = await Promise.all([
		placesOf(SessionWorkspace.name, true, ctx),
		placesOf(Project.name, false, ctx),
	]);
	const names = new Map(projects.map(({ workspace, name }) => [workspace, name]));
	const found = rows
		.flatMap(({ workspace, name, path, activity }) => {
			const known = reach(key, path);
			if (known === undefined) return [];
			const nearest = known.findLast((each) => names.has(each.workspace));
			const row = {
				id: workspace,
				name,
				project: nearest === undefined ? null : { id: nearest.workspace, name: nearest.name },
				state: STATE[activity?.attention ?? "none"],
				madeAt: activity?.madeAt ?? 0,
				activeAt: activity?.touchedAt ?? 0,
				places: known.map((each) => each.workspace as string),
			};
			return [row];
		})
		.filter((row) => (project === undefined || row.places.includes(project)) && (state ?? row.state) === row.state)
		.sort((a, b) => b.activeAt - a.activeAt);
	return { sessions: found.slice(0, limit).map(({ places: _places, ...row }) => row), more: found.length > limit };
}

/** Session `id`, its name and project; refused where `key` doesn't reach it. */
export async function sessionAt(key: KeyRow, id: WorkspaceId, ctx: Root) {
	const path = await pathOf(key, id, ctx);
	const self = path?.at(-1);
	if (path === undefined || self?.kind !== SessionWorkspace.name) throw new Refusal("not_found", "No such session.");
	const project = path.findLast(({ kind }) => kind === Project.name);
	return {
		session: sessionOf(id) as SessionId,
		name: self.name,
		project: project === undefined ? null : { id: project.workspace, name: project.name },
	};
}

/** The machines sessions of `project` can work on. */
export async function machinesOf(project: WorkspaceId, ctx: Root) {
	const { rows } = await look((await ctx.get(Machines, { workspace: project })).machines, ctx);
	return rows
		.filter(({ access, agentsWork }) => access === "use" && agentsWork)
		.map(({ machine, name, status }) => ({ id: machine, name, status }));
}

/** The models new sessions of `project` can use: listed for the person, their rows read as the server, whose they are. */
export async function modelsOf(project: WorkspaceId, host: ServerRuntime["host"], ctx: Root) {
	const models = await ctx.get(SessionModels, { workspace: project, agents: "new" });
	await until(models.complete, (now) => now === true, ctx);
	const seen = new Set((await look(models.listed, ctx)).rows.map(({ provider }) => provider));
	const providers = await host.root(async (root) => {
		const own = withTicks(await root.get(SessionModels, { workspace: project, agents: "new" }), "worker");
		if (own === undefined) return [];
		await until(own.complete, (now) => now === true, root);
		return own.list({}, root);
	}, ctx);
	return providers
		.filter(({ provider }) => seen.has(provider))
		.flatMap(({ provider, name, models: rows }) =>
			rows.map((row) => ({
				provider,
				providerName: name,
				model: row.model,
				name: row.name,
				thinking: row.thinkingLevels,
			})),
		);
}
