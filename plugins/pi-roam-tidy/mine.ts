// A person's way in: each call acts as them, and gives them only what they may see now.

import {
	type Admission,
	allow,
	callerKeyOf,
	constant,
	deny,
	epochNow,
	type FacetHost,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { Engine, inPlaces, judgeOf } from "./engine.ts";
import { asPerson, judged, listed, rowOf, type Seen, sessionsIn } from "./facts.ts";
import { messages } from "./messages.ts";
import { DAYS_USUAL, type Done, MANY, Mine } from "./own.ts";
import { isStill } from "./reasons.ts";
import { ruleOf, TidyStore } from "./store.ts";
import { timersOf } from "./timers.ts";

const NOT_PERSON: Admission<never> = deny("tidy: people only");

export function serveMine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Mine,
		(_params, _principal, admitted, self) => {
			// Cast: admitted with their id.
			const person = admitted.person as PersonId;
			const store = self.get(TidyStore, {});
			const engine = self.get(Engine, {});
			const runtime = self.registry(ServerRuntime);
			const machines = self.registry(MachineConnections);
			type At = Parameters<typeof store.rule>[1];
			const judge = () => judgeOf(runtime.value, machines.value, store);
			const unsure = async (ctx: At) =>
				(await runtime.value.host.root((root) => timersOf([], runtime.value, root), ctx)).silent.slice();

			/** Those of `sessions` that stand no longer archived; what is said of them is brought up to date. */
			const refresh = async (sessions: readonly SessionId[], ctx: At): Promise<boolean> => {
				if (sessions.length === 0) return false;
				const back = await runtime.value.host.root(async (root) => {
					const things = await root.get(Things, {});
					// Casts: a session is a workspace, by the same id.
					const at = await things.archivedOf({ workspaces: sessions as unknown as WorkspaceId[] }, root);
					return at.filter(({ archived }) => !archived).map(({ workspace }) => workspace as unknown as SessionId);
				}, ctx);
				if (back.length > 0) await store.restored({ person, sessions: back, now: epochNow() }, ctx);
				return back.length > 0;
			};
			/** Those of `rows` in places this person still sees: the names of the others are no longer theirs. */
			const theirs = (rows: readonly Done[], ctx: At): Promise<Done[]> =>
				runtime.value.host.root(async (root) => {
					const things = await root.get(Things, {});
					const callerKey = callerKeyOf({ kind: "person", person });
					const places = new Map<string, boolean>();
					const found: Done[] = [];
					for (const row of rows) {
						const { place } = row;
						if (!places.has(place))
							places.set(
								place,
								(await things.answerOf({ workspace: place, thing: place, callerKey }, root)) !== null,
							);
						if (places.get(place) === true) found.push(row);
					}
					return found;
				}, ctx);

			return {
				revision: store.revision,
				job: self.derive([engine.jobs], ([jobs]) => jobs.find((each) => each.person === person)?.job ?? null),
				look: ({ scope }, ctx) =>
					asPerson(runtime.value.host, person, ctx, async (own) => {
						const found = listed(await judged(await sessionsIn(scope, own), person, judge(), own));
						return { ...found, unsure: await unsure(own) };
					}),
				archive: async ({ batch, by, picks }, ctx) => {
					const { started } = await engine.start({ person, batch, by, picks }, ctx);
					if (started === "busy")
						throw invalid("args", "tidy: another list is still being archived for you", {
							message: messages.message("busy"),
						});
					return { started: true };
				},
				restore: async (what, ctx) => {
					const sessions =
						what.kind === "sessions"
							? what.sessions
							: (await store.archives({ person, archived: false, batch: what.batch, limit: MANY }, ctx)).rows
									.filter(({ restoredAt }) => restoredAt === 0)
									.map(({ session }) => session);
					if (sessions.length === 0) return { restored: [], refused: 0 };
					return engine.restore({ person, sessions }, ctx);
				},
				history: async ({ limit, archived, batch }, ctx) => {
					const all = async () =>
						(await store.archives({ person, archived: true, batch: null, limit: MANY }, ctx)).rows;
					let standing = await all();
					if (
						await refresh(
							standing.map(({ session }) => session),
							ctx,
						)
					)
						standing = await all();
					const { length } = await theirs(standing, ctx);
					const { rows, more } = await store.archives({ person, archived, batch, limit }, ctx);
					return { rows: await theirs(rows, ctx), more, count: length };
				},
				rule: async (_args, ctx) => ruleOf(await store.rule({ person }, ctx), DAYS_USUAL),
				preview: ({ days, places }, ctx) =>
					asPerson(runtime.value.host, person, ctx, async (own) => {
						const since = new Map((await store.since({ person }, own)).map((row) => [row.session, row.since]));
						const now = epochNow();
						const old = (await inPlaces({ places }, own)).filter(({ session, touchedAt }) =>
							isStill(touchedAt, since.get(session) ?? 0, days, now),
						);
						const all: Seen[] = await judged(old, person, judge(), own);
						const silent = await unsure(own);
						// Said once for all, where it is Automations that doesn't tell.
						const isFree = ({ why }: Seen) =>
							why.length === 0 || (silent.length > 0 && why.every((reason) => reason === "unsure"));
						return {
							rows: all.filter(isFree).slice(0, MANY).map(rowOf),
							left: all
								.filter((each) => !isFree(each))
								.slice(0, MANY)
								.map(rowOf),
							unsure: silent,
						};
					}),
				turnOn: async ({ days, places }, ctx) => {
					const there = await asPerson(runtime.value.host, person, ctx, (own) => inPlaces({ places }, own));
					await store.turnOn({ person, days, places, sessions: there.map(({ session }) => session) }, ctx);
					// They saw just now what goes: it needn't wait for the hour.
					await engine.lookSoon({}, ctx);
					return null;
				},
				turnOff: async (_args, ctx) => {
					await store.turnOff({ person }, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person as string }) : NOT_PERSON),
		},
	);
}
