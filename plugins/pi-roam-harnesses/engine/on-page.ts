// What the page knows of the harnesses at a place: their provider's thing, and which can work on its machines.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { useAction, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { firstOffered } from "@earendil-works/pi-roam/v1/web/providers";
import { useCallback, useEffect, useState } from "react";
import { HARNESSES, type HarnessId } from "../harnesses.ts";
import { atSpeed, HarnessProvider, type HarnessProviderId, harnessIn, ownModelIn, speedIn } from "./contract.ts";
import { HarnessesHere, type MachineHarnesses } from "./here.ts";
import { HarnessLists } from "./listed.ts";

/** The harnesses' provider at `workspace`: `undefined` while loading, `null` where there is none. */
export function useProvider(workspace: WorkspaceId): ProviderId | null | undefined {
	const things = useThings(workspace, { kind: HarnessProvider });
	if (things.kind === "loading") return undefined;
	// Cast: a thing of a model provider's kind is a provider.
	return things.kind === "ready" ? ((things.rows.at(-1)?.thing as ProviderId | undefined) ?? null) : null;
}

export const harnessOf = (choice: ModelChoice | null | undefined, provider: ProviderId | null | undefined) =>
	choice != null && choice.provider === provider ? harnessIn(choice.model) : undefined;

/** A session's or a new session's model that is `harness`. */
export const choiceOf = (provider: ProviderId, harness: HarnessId): ModelChoice => ({
	provider,
	model: harness as string as ModelId,
	thinking: "off",
});

/**
 * The rows of `harness` alone, named by its own models: `itself` is the choice of the one it has by itself.
 */
export const onlyOf = (
	rows: readonly ProviderRows[],
	provider: ProviderId | null | undefined,
	harness: HarnessId,
	itself: string,
): ProviderRows[] =>
	rows
		.filter((row) => row.provider === provider)
		.map((row) => ({
			...row,
			name: HARNESSES[harness].title,
			models: row.models
				.filter(({ model }) => harnessIn(model) === harness)
				.map((one) => ({
					...one,
					name: ownModelIn(one.model) === "" ? itself : one.name.slice(one.name.indexOf(": ") + 2),
				})),
		}));

/**
 * What Pi's pickers get of `rows` (`onlyOf`) while `value` is chosen: each model once, the chosen one at the efforts of
 * its speed, and `value` without its speed. `isThere`: whether to list a model that isn't chosen.
 */
export function withoutSpeeds(
	rows: readonly ProviderRows[],
	value: ModelChoice,
	isThere: (model: string) => boolean = () => true,
): { readonly models: ProviderRows[]; readonly value: ModelChoice } {
	const plain = atSpeed(value.model, "");
	const models = rows.map((row) => {
		const chosen = row.models.find(({ model }) => model === value.model);
		return {
			...row,
			models: row.models
				.filter(({ model }) => speedIn(model) === "" && (model === plain || isThere(model)))
				.map((one) =>
					one.model === plain && chosen !== undefined
						? { ...one, reasoning: chosen.reasoning, thinkingLevels: chosen.thinkingLevels }
						: one,
				),
		};
	});
	return { models, value: plain === value.model ? value : { ...value, model: plain } };
}

/** The speeds `rows` list for the model of `value` beside its normal one. */
export const speedsOf = (rows: readonly ProviderRows[], value: ModelChoice): { id: string; name: string }[] =>
	rows.flatMap((row) =>
		row.models
			.filter(({ model }) => speedIn(model) !== "" && atSpeed(model, "") === atSpeed(value.model, ""))
			.map(({ model, name }) => ({ id: speedIn(model), name: name.slice(name.lastIndexOf(" · ") + 3) })),
	);

/**
 * `next` as Pi's picker gave it for a harness that has `now`. Another effort keeps the speed. Another model starts at its
 * normal speed, and where no effort was chosen yet at the one it starts with by itself (`first`), else a middle one.
 */
export function picked(now: ModelChoice, next: ModelChoice, first: ThinkingLevel | "" | undefined): ModelChoice {
	if (next.model === atSpeed(now.model, "")) return { ...next, model: now.model };
	if (ownModelIn(next.model) === "" || next.thinking !== "off") return next;
	return { ...next, thinking: first || "medium" };
}

/** `rows` without the harnesses. */
export const withoutHarnesses = (rows: readonly ProviderRows[], provider: ProviderId | null | undefined) =>
	rows.filter((row) => row.provider !== provider);

/** Pi's model to go back to: `last`, while it is still offered, else what a new session would start with. */
export function piChoice(
	rows: readonly ProviderRows[] | undefined,
	provider: ProviderId | null | undefined,
	...last: (ModelChoice | null | undefined)[]
): ModelChoice | null {
	const others = withoutHarnesses(rows ?? [], provider);
	const isOffered = (choice: ModelChoice | null | undefined): choice is ModelChoice =>
		choice != null &&
		others.some((row) => row.provider === choice.provider && row.models.some(({ model }) => model === choice.model));
	return last.find(isOffered) ?? firstOffered(others);
}

/** What is known of the harnesses' lists at `workspace` beside Pi's rows (`read`); `undefined`: not yet. */
export function useLists<const R extends readonly ("lists" | "details" | "old")[]>(
	workspace: WorkspaceId,
	provider: ProviderId | null | undefined,
	read: R,
) {
	const at = provider == null ? undefined : { workspace, provider: provider as string as HarnessProviderId };
	const hold = useHeld(HarnessLists, at, read);
	return hold.kind === "ready" ? hold.held.data : undefined;
}

const NO_READ = [] as const;

/** The harnesses on the machines of `workspace`; none known while they are asked, or where they can't be. */
export function useHere(workspace: WorkspaceId): {
	readonly machines: readonly MachineHarnesses[] | undefined;
	readonly isAsking: boolean;
	readonly again: () => void;
} {
	const hold = useHeld(HarnessesHere, { workspace }, NO_READ);
	const look = hold.kind === "ready" ? hold.held.can.ask?.look : undefined;
	const { run, pending } = useAction();
	const [machines, setMachines] = useState<readonly MachineHarnesses[]>();
	const ask = useCallback(
		async (again: boolean) => {
			if (look === undefined) return;
			const result = await run((ctx) => look({ again }, ctx));
			if (result.kind === "done") setMachines(result.value);
		},
		[look, run],
	);
	useEffect(() => {
		void ask(false);
	}, [ask]);
	return { machines, isAsking: pending, again: () => void ask(true) };
}
