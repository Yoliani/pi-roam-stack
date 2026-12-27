// What the page reads of a council, asked again whenever one of its discussions changes.

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { type Owned, useAction, useThings } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useMemo, useState } from "react";
import { isTextOnly, type Look, MEMBERS_MIN, type Seat, type Setup } from "./contract.ts";

export type Read<T> = { readonly value?: T; readonly error?: string };

/** What `read` answers for `key`, asked again when `key` or `when` changes; what was read stays meanwhile. */
export function useRead<T>(of: Owned, key: string, when: unknown, read: (ctx: Context) => Promise<T>): Read<T> {
	const { overlap } = useAction(of);
	const [now, setNow] = useState<{ readonly key: string } & Read<T>>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `read` is new at each render; `key` and `when` say what it reads
	useEffect(() => {
		let isCurrent = true;
		void overlap(read).then((reply) => {
			if (!isCurrent) return;
			if (reply.kind === "done") setNow({ key, value: reply.value });
			else setNow((before) => ({ ...(before?.key === key ? before : { key }), error: reply.error }));
		});
		return () => {
			isCurrent = false;
		};
	}, [of, key, when, overlap]);
	return now?.key === key ? now : {};
}

/** The models that may sit in a council in `workspace`, and the providers left out as theirs keep tools of their own. */
export function useMemberModels(workspace: WorkspaceId) {
	const models = useSessionModels(workspace, "new");
	const providers = useThings(workspace, { kind: ModelProvider });
	return useMemo(() => {
		if (models.kind === "failed") return { kind: "failed", error: models.error } as const;
		if (models.kind === "unavailable") return { kind: "failed", error: models.why } as const;
		if (models.kind === "loading" || providers.kind === "loading") return { kind: "loading" } as const;
		const things = providers.kind === "ready" ? providers.rows : [];
		const mayNot = new Set<string>(things.filter(({ kind }) => !isTextOnly(kind)).map(({ thing }) => thing));
		const rows = models.rows.filter(({ provider }) => !mayNot.has(provider));
		const left = models.rows.filter(({ provider }) => mayNot.has(provider)).map(({ name }) => name);
		return { kind: "ready", rows, left } as const;
	}, [models, providers]);
}

/** The looks of `setup` by what `rows` offer, for a form whose council isn't stored yet. */
export function looksIn(setup: Pick<Setup, "members" | "chair">, rows: readonly ProviderRows[]) {
	const look = ({ provider, model }: Seat["model"]): Look => {
		const row = rows.find((each) => each.provider === provider);
		const info = row?.models.find((each) => each.model === model);
		const isPriced = info !== undefined && (info.cost.input > 0 || info.cost.output > 0);
		return {
			name: info?.name ?? model,
			provider: row?.name ?? "",
			kind: "" as Look["kind"],
			there: info !== undefined,
			price: isPriced ? { input: info.cost.input, output: info.cost.output } : null,
		};
	};
	const { members, chair } = setup;
	return {
		members: members.map(({ model }) => look(model)),
		chair: look(chair.kind === "model" ? chair.model : members[chair.member]!.model),
	};
}

/** How many members a new council starts with, if there are models enough. */
const FIRST = 3;

/** Seats for a new council: models of as many providers as there are, the nearest first. */
export function suggested(rows: readonly ProviderRows[]): Seat[] {
	const seats: Seat[] = [];
	const near = [...rows].reverse();
	const most = Math.max(0, ...rows.map(({ models }) => models.length));
	for (let at = 0; at < most && seats.length < FIRST; at++)
		for (const { provider, models } of near) {
			const info = models[at];
			if (info === undefined || seats.length === FIRST) continue;
			const thinking = info.thinkingLevels.includes("medium") ? "medium" : (info.thinkingLevels[0] ?? "off");
			seats.push({ model: { provider, model: info.model, thinking }, role: "" });
		}
	// One model alone may sit twice.
	const [only] = seats;
	while (only !== undefined && seats.length < MEMBERS_MIN) seats.push(only);
	return seats;
}
