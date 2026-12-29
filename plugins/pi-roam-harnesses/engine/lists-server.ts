// The harnesses' lists on the server: asked where somebody looks at them, kept with their age (`server.ts`), never in the
// way of a start. A list that fails keeps the last good one.

import { homedir } from "node:os";
import {
	allow,
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	contribute,
	deny,
	type FacetHost,
	map,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, ServerRuntime, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { HARNESS_ID_MAX, HARNESS_IDS, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessProvider, type HarnessProviderId } from "./contract.ts";
import { HarnessLists, type MachineList, type ModelDetail } from "./listed.ts";
import { listCommand, listModels } from "./lists.ts";
import { machinesOf } from "./machines.ts";
import { type Known, UNKNOWN } from "./now.ts";
import { keyIn, Rows } from "./rows.ts";

/** How long a list serves, and how long one that failed isn't asked again by itself. */
const FRESH_MS = 12 * 3_600_000;
const FAILED_MS = 10 * 60_000;

const Where = obj({ machine: str(), harnesses: arr(str<HarnessId>({ max: HARNESS_ID_MAX })) });

export const Lists = harnessesPlugin.local("model-lists", {
	version: 1,
	params: {},
	members: {
		/** The lists asked now and those that failed last, by machine and harness (`keyOf`). */
		now: map(oneOf("asking", "failed")),
		/** Asks for the lists that are old, or for all `again`; done when they are there. Answers how many came and failed. */
		ask: method(
			obj({ workspace: WorkspaceId, where: arr(Where), again: bool() }),
			obj({ came: arr(str()), failed: arr(str()) }),
		),
		/** The same for This device and every harness. */
		askHere: method(obj({ workspace: WorkspaceId, again: bool() }), obj({ came: arr(str()), failed: arr(str()) })),
	},
});

const keyOf = (machine: string, harness: HarnessId) => `${machine} ${harness}`;

export function serveLists(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Lists, (_params, self) => {
		const machines = machinesOf(self);
		const runtime = self.registry(ServerRuntime);
		const now = self.writable<Readonly<Record<string, "asking" | "failed">>>({});
		const asked = new Map<string, Promise<boolean>>();
		const failedAt = new Map<string, number>();
		let isOver = false;
		self.open(
			async () => null,
			() => {
				isOver = true;
			},
		);
		const say = (key: string, is: "asking" | "failed" | undefined) => {
			if (isOver) return;
			const { [key]: _was, ...others } = now.value;
			now.set(is === undefined ? others : { ...others, [key]: is });
		};
		const ask = async (
			{
				workspace,
				where,
				again,
			}: { workspace: WorkspaceId; where: { machine: string; harnesses: HarnessId[] }[]; again: boolean },
			ctx: Ctx<PiRoamPrincipal>,
		) => {
			const rows = await rowsAt(ctx);
			const came: string[] = [];
			const failed: string[] = [];
			await Promise.all(
				where.flatMap(({ machine, harnesses }) =>
					harnesses.map(async (harness) => {
						if (listCommand(harness) === undefined) return;
						const key = keyOf(machine, harness);
						const at = rows.known.value[harness]?.machines.find((one) => one.machine === machine)?.at ?? 0;
						const isFresh = Date.now() - at < FRESH_MS || Date.now() - (failedAt.get(key) ?? 0) < FAILED_MS;
						if (isFresh && !again && !asked.has(key)) return;
						const under = asked.get(key) ?? one(harness, key, machine);
						asked.set(key, under);
						((await under) ? came : failed).push(harness);
					}),
				),
			);
			return { came, failed };

			async function one(harness: HarnessId, key: string, machine: string): Promise<boolean> {
				say(key, "asking");
				try {
					const isHere = machine === machines.device();
					const { models, holds } = await listModels(
						harness,
						machines.launchAt(workspace, machine),
						isHere ? homedir() : "~",
					);
					// The plugin's own call: whoever asked may be gone by now.
					await runtime.value.host.root(
						async (own) =>
							(await rowsAt(own)).learn(
								{
									harness,
									known: { ...UNKNOWN, models: [...models] },
									machine,
									isList: true,
									...(holds && { holds }),
								},
								own,
							),
						BACKGROUND_CONTEXT,
					);
					failedAt.delete(key);
					say(key, undefined);
					return true;
				} catch {
					// Not there, signed out, too slow or changed: the page says so, and what was known stays.
					failedAt.set(key, Date.now());
					say(key, "failed");
					return false;
				} finally {
					asked.delete(key);
				}
			}
		};
		return {
			// Cast: Chord's map takes the read-only record as it is.
			now: self.derive([now], ([all]) => all as Record<string, "asking" | "failed">),
			ask,
			askHere: async ({ workspace, again }, ctx) => {
				const machine = machines.device();
				if (machine === null) return { came: [], failed: [] };
				return ask({ workspace, where: [{ machine, harnesses: [...HARNESS_IDS] }], again }, ctx);
			},
		};
	});
	// One for the Pi, for as long as the plugin is there.
	contribute(host, harnessesPlugin.id("keep-lists"), (self) => {
		self.get(Lists, {});
	});
	host.serve(
		HarnessLists,
		({ provider }, _principal, _admitted, self) => {
			const { known } = self.get(Rows, { thing: provider });
			const { now } = self.get(Lists, {});
			return {
				lists: self.derive([known, now], ([all, asking]) => listsIn(all, asking)),
				details: self.derive([known], ([all]) => detailsIn(all)),
				old: self.derive([known], ([all]) =>
					Object.entries(all).flatMap(([harness, { old }]) => old.map(({ id }) => `${harness}/${id}`)),
				),
			};
		},
		{
			admit: ({ workspace, provider }, principal, self) =>
				self.derive([givesTo(self, workspace, callerOfPrincipal(principal))], ([given]) =>
					Object.hasOwn(given, workspace) && given[provider]?.kind === HarnessProvider.name
						? allow({})
						: deny("harnesses: not present in this workspace"),
				),
		},
	);
}

type AllKnown = Readonly<Record<string, Known>>;

/** The rows of this Pi's harnesses. */
async function rowsAt(ctx: Ctx<PiRoamPrincipal>) {
	const { thing } = await piOf(ctx);
	return ctx.get(Rows, { thing });
}

/** This Pi's own place, and the harnesses' provider in it. */
export async function piOf(ctx: Ctx<PiRoamPrincipal>): Promise<{
	readonly pi: WorkspaceId;
	readonly thing: HarnessProviderId;
}> {
	const pi = await (await ctx.get(Things, {})).pi({}, ctx);
	return { pi, thing: thingIdFor(pi, HarnessProvider, keyIn(pi)) };
}

function listsIn(known: AllKnown, asking: Readonly<Record<string, "asking" | "failed">>): MachineList[] {
	const kept = Object.entries(known).flatMap(([harness, { machines }]) =>
		// Cast: only the harnesses' ids are kept there.
		machines.map(({ machine, at, models, mayHoldMore = false }) => ({
			machine,
			at,
			models,
			mayHoldMore,
			harness: harness as HarnessId,
		})),
	);
	const there = new Set(kept.map(({ machine, harness }) => keyOf(machine, harness)));
	const first = Object.keys(asking)
		.filter((key) => !there.has(key))
		.map((key) => {
			const at = key.lastIndexOf(" ");
			return {
				machine: key.slice(0, at),
				harness: key.slice(at + 1) as HarnessId,
				at: 0,
				models: [],
				mayHoldMore: false,
			};
		});
	return [...kept, ...first].map((one) => ({ ...one, is: asking[keyOf(one.machine, one.harness)] ?? "known" }));
}

const detailsIn = (known: AllKnown): ModelDetail[] =>
	Object.entries(known).flatMap(([harness, { models }]) =>
		models.flatMap(({ id, first, speeds = [] }) =>
			first === undefined && speeds.length === 0
				? []
				: [
						{
							harness: harness as HarnessId,
							model: id,
							first: first ?? ("" as const),
							speeds: speeds.map((speed) => ({ id: speed.id, about: speed.about, times: speed.times })),
						},
					],
		),
	);
