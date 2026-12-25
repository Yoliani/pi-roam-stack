// A value read from the server for a component: read anew when its key changes, the last one kept on screen meanwhile.

import type { Context } from "@earendil-works/pi-roam/v1";
import { type Held, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import type { Pulls } from "./contract.ts";

export type PullsReader = Held<typeof Pulls, readonly []>["plain"];

export function useRead<T>(
	key: string,
	read: (ctx: Context) => Promise<T>,
): { readonly value?: T; readonly error?: string | undefined } {
	const { overlap } = useAction();
	const [answer, setAnswer] = useState<{ readonly value?: T; readonly error?: string | undefined }>({});
	const ask = useEffectEvent(() => overlap(read));
	// biome-ignore lint/correctness/useExhaustiveDependencies: another key is what asks for another read
	useEffect(() => {
		let current = true;
		void ask().then((reply) => {
			if (!current) return;
			if (reply.kind === "done") setAnswer({ value: reply.value });
			else if (reply.kind === "failed") setAnswer((was) => ({ ...was, error: reply.error }));
		});
		return () => {
			current = false;
		};
	}, [key]);
	return answer;
}
