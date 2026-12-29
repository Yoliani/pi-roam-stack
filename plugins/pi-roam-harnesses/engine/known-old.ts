// What was kept of the harnesses' models before 0.8.0, and what becomes of it.

import { arr, int, map, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { HARNESS_IDS } from "../harnesses.ts";
import { groupsOf, OwnModel, traitsOf } from "./models.ts";
import { type Known, UNKNOWN } from "./now.ts";

const KnownV1 = obj({
	/** `efforts` only of a model that was at work. */
	models: arr(
		obj({ id: str(), name: str(), window: int({ min: 0 }), seen: int({ min: 0 }), efforts: opt(arr(ThinkingLevel)) }),
	),
	window: int({ min: 0 }),
});
export const KeptV1 = obj({ known: map(KnownV1) });

/** Where each effort and speed was a model of its own they are one now; the choices of before stay. */
export function fromV1({ known }: Static<typeof KeptV1>): { known: Record<string, Known> } {
	return {
		known: Object.fromEntries(
			HARNESS_IDS.flatMap((harness) => {
				const was = known[harness];
				if (was === undefined) return [];
				const byId = new Map(was.models.map((one) => [one.id, one]));
				const groups = groupsOf(
					harness,
					was.models.map(({ id, name }) => ({ value: id, name })),
				);
				const models = groups.map((group): OwnModel => {
					const all = (group.variants.length === 0 ? [group] : group.variants).flatMap(
						({ id }) => byId.get(id) ?? [],
					);
					const efforts = group.variants.length === 0 ? all[0]?.efforts : undefined;
					return {
						id: group.id,
						name: group.name,
						window: Math.max(0, ...all.map(({ window }) => window)),
						seen: Math.max(0, ...all.map(({ seen }) => seen)),
						...traitsOf(group),
						...(efforts && { efforts }),
						...(all.some((one) => one.efforts !== undefined) && { isUsed: true }),
					};
				});
				const now = new Set(models.map(({ id }) => id));
				const old = was.models.flatMap(({ id, name }) => (now.has(id) ? [] : [{ id, name }]));
				return [[harness, { ...UNKNOWN, models, window: was.window, old }]];
			}),
		),
	};
}

/** What the 0.8.0 on trial kept: a list as it was printed, also where the account has less of it. */
export const KeptV2 = obj({
	known: map(
		obj({
			models: arr(OwnModel),
			window: int({ min: 0 }),
			machines: arr(obj({ machine: str(), at: int({ min: 0 }), models: arr(str()) })),
			old: arr(obj({ id: str(), name: str() })),
		}),
	),
});

/** Devin's list is read anew: it held models the plan lacks. */
export const fromV2 = ({ known }: Static<typeof KeptV2>): { known: Record<string, Known> } => ({
	known: Object.fromEntries(
		Object.entries(known).map(([harness, one]) => [
			harness,
			{
				...one,
				machines: one.machines.map((there) => ({ ...there, at: harness === "devin" ? 0 : there.at, lacks: [] })),
			},
		]),
	),
});
