// Starting a session a person asked for in their project, by the role they gave the captain there: everything is done as
// the captain's own agent, so Pi's rules decide each step. Its first message goes by Agent to agent, as any session's
// agent may send one. Where the role, the project's agent network or its defaults don't allow it, nothing is started and
// the person gets the card.

import {
	type Ctx,
	foldName,
	isChordError,
	type KindName,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	RolePlaces,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MessagesId, MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type LocationChoiceInput, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { getThingWith, makeWorkspaceAsAgents, type SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { Captain, type Found } from "./contract.ts";

type Agent = Ctx<PiRoamPrincipal>;
type Here = SessionObjects["here"];

/** The places the captain's agent has a role at: of `kind`, or with `makes` those where it may make one. */
async function placesOf(kind: KindName | "", makes: KindName | "", ctx: Agent) {
	const params = { under: PI_WORKSPACE, kind, containers: kind === "", makes, activity: kind !== "" };
	return (await until((await ctx.get(RolePlaces, params as never)).list, () => true, ctx)).rows;
}

/** The place `named` names, by its id or its name, where the captain's agent may make a session; none if two do. */
async function projectOf(named: string, ctx: Agent): Promise<WorkspaceId | undefined> {
	const rows = (await placesOf("", SessionWorkspace.name, ctx)).filter(({ kind }) => kind !== Captain.name);
	const found = rows.filter(
		({ workspace, name }) => workspace === named.trim() || foldName(name) === foldName(named.trim()),
	);
	return found.length === 1 ? found[0]!.workspace : undefined;
}

/** The Agent to agent thing in effect at `workspace` for the captain's agent. */
async function networkAt(workspace: WorkspaceId, ctx: Agent) {
	const list = await ctx.get(ThingsList, { workspace, kind: MessagesKind.name, from: "" });
	return (await until(list.list, () => true, ctx)).rows.findLast((row) => !row.hidden)?.thing;
}

type Asked = {
	readonly name: string;
	readonly brief: string;
	readonly project: string;
	readonly location: LocationChoiceInput | undefined;
	readonly model: ModelChoice | undefined;
	/** Names the first message: sent again, it is placed once. */
	readonly call: string;
};

/** The session started in `asked.project`; `undefined` where the captain's agent may not, or it isn't clear where. */
export async function startIn(here: Here, asked: Asked, ctx: Agent): Promise<SessionId | undefined> {
	const project = asked.project.trim() === "" ? undefined : await projectOf(asked.project, ctx).catch(refused);
	if (project === undefined) return undefined;
	const network = await networkAt(here.info.value.workspace, ctx);
	if (network === undefined) return undefined;
	// Another network takes messages from Admins alone.
	const admin = withTicks(await ctx.get(Workspace, { workspace: project }), "share") !== undefined;
	const there = await networkAt(project, ctx);
	if (there === undefined || (there !== network && !admin)) return undefined;
	const input = {
		...(asked.location === undefined ? {} : { location: asked.location }),
		...(asked.model === undefined ? {} : { model: asked.model }),
	};
	const made = await makeWorkspaceAsAgents(here, project, SessionWorkspace, { name: asked.name, input }, ctx).catch(
		refused,
	);
	if (made === undefined) return undefined;
	const session = sessionOf(made);
	try {
		// Cast: a row of that kind's list is one of its things.
		const messages = await getThingWith(MessagesKind, network as MessagesId, "use", ctx);
		await messages.send({ session, message: asked.brief, call: asked.call }, ctx);
	} catch (error) {
		// It never began: no trace of it stays in the project.
		const place = withTicks(await ctx.get(Workspace, { workspace: project }), "move");
		await place?.archiveWorkspace({ workspace: made, archived: true }, ctx);
		return refused(error);
	}
	return session;
}

/** `undefined` for a refusal by Pi's rules; any other failure as it came. */
function refused(error: unknown): undefined {
	if (isChordError(error, "forbidden")) return undefined;
	throw error;
}

type Look = {
	readonly project?: string;
	readonly name?: string;
	readonly state?: Found["state"];
	readonly limit?: number;
};

/** The sessions the captain's agent has a role in, the newest activity first, but its own chat. */
export async function findSessions(
	here: Here,
	{ project, name, state, limit = 20 }: Look,
	ctx: Agent,
): Promise<Found[]> {
	const has = (text: string, part: string | undefined) =>
		part === undefined || foldName(text).includes(foldName(part.trim()));
	const rows = await placesOf(SessionWorkspace.name, "", ctx);
	return rows
		.filter(({ workspace }) => workspace !== here.info.value.workspace)
		.map((row) => {
			const { attention, touchedAt } = row.activity!;
			const now = attention === "failed" || attention === "working" ? attention : ("idle" as const);
			const place = row.path.at(-2)?.name ?? "";
			return {
				session: sessionOf(row.workspace),
				name: row.name,
				project: place,
				state: now,
				lastActiveAt: touchedAt,
			};
		})
		.filter((row) => has(row.name, name) && has(row.project, project) && (state === undefined || row.state === state))
		.sort((a, b) => b.lastActiveAt - a.lastActiveAt)
		.slice(0, limit);
}
