// Values in Pi's vault, each by its ticket, for the store alone; and how the store refuses.

import {
	type Ctx,
	type EpochMs,
	epochNow,
	invalid,
	type MessageData,
	type PiRoamPrincipal,
	PluginError,
	type Reference,
	reportError,
	until,
} from "@earendil-works/pi-roam/v1";
import type { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";

/** Refuses with `text` for logs and agents, and `message` for the owner. Neither has a value in it. */
export const refuse = (text: string, message: MessageData) => invalid("args", `secrets: ${text}`, { message });

/** The time of a change after one at `before`: always later, so that no two texts of one row share it. */
export const later = (before: EpochMs): EpochMs => Math.max(epochNow(), before + 1) as EpochMs;

export type Values = ReturnType<typeof vaultValues>;

/** The values `owner`'s thing has in `vault`. Pi's vault takes none before `fileVault` is made, on its first start. */
export function vaultValues(
	vault: Reference<typeof Secrets>,
	owner: Reference<typeof OneThing>,
	fileVault: Reference<typeof OneThing>,
) {
	return {
		/** Keeps `bytes` and clears them; answers their ticket. */
		put: async (bytes: Uint8Array, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
			const thing = await until(owner.thing, (id) => id !== "", ctx);
			await until(fileVault.thing, (id) => id !== "", ctx);
			const token = await vault.put({ thing, value: bytes }, ctx);
			bytes.fill(0);
			return token;
		},
		/**
		 * The value of the row `read` answers, as text, with that very row; `nameOf` names it when it can't be opened any
		 * more. One replaced while it was opened has another ticket: then that one.
		 */
		open: async <Row extends { readonly token: string }>(
			read: () => Promise<Row>,
			nameOf: (row: Row) => string,
			ctx: Ctx<PiRoamPrincipal>,
		): Promise<{ readonly row: Row; readonly text: string }> => {
			for (let row = await read(); ; ) {
				try {
					const request = { thing: owner.thing.value, token: row.token };
					const text = await withSecret(vault, request, (bytes) => new TextDecoder().decode(bytes), ctx);
					return { row, text };
				} catch (error) {
					if (!valueUnavailable(error)) throw error;
					const now = await read();
					if (now.token === row.token)
						throw new PluginError(
							secretsPlugin.id("lost"),
							`secrets: the value of ${nameOf(row)} can't be opened on this Pi`,
							{ message: messages.message("lost") },
						);
					row = now;
				}
			}
		},
		/** Removes one that no row names. */
		drop: async (token: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			try {
				await vault.remove({ thing: owner.thing.value, token }, ctx);
			} catch (error) {
				// The next start removes it.
				reportError("secrets: a deleted encrypted value stays until the next start", error, ctx);
			}
		},
	};
}
