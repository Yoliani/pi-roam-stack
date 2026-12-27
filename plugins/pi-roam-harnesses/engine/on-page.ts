// What the page knows of the harnesses at a place: their provider's thing, and which can work on its machines.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { useAction, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { firstOffered } from "@earendil-works/pi-roam/v1/web/providers";
import { useCallback, useEffect, useState } from "react";
import { HARNESSES, type HarnessId } from "../harnesses.ts";
import { HarnessProvider, harnessIn, ownModelIn } from "./contract.ts";
import { HarnessesHere, type MachineHarnesses } from "./here.ts";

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

/** `next` as picked for a harness: after its default, one of its own models starts at a middle effort, not the lowest. */
export const atMiddleEffort = (
	next: ModelChoice,
	now: ModelChoice | null,
	rows: readonly ProviderRows[] | undefined,
): ModelChoice => {
	if (next.model === now?.model || ownModelIn(next.model) === "" || ownModelIn(now?.model ?? "") !== "") return next;
	const levels = rows?.flatMap(({ models }) => models).find(({ model }) => model === next.model)?.thinkingLevels ?? [];
	const usual = (["medium", "high", "low"] as const).find((level) => levels.includes(level));
	return usual === undefined ? next : { ...next, thinking: usual };
};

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
