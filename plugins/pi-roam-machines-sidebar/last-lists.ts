// What each other machine's Pi had when it was last read, kept on this Pi's server: an offline machine's sessions are
// still listed after a reload or a restart. Only names, times and folders, and only while the machine is one of this Pi's:
// one that was removed goes at the next read of any, and at the next start.

import {
	checkValue,
	EpochMs,
	epochNow,
	type FacetHost,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	str,
	type ThingId,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { machinesPlugin } from "./plugin.ts";
import { RemoteAnswer } from "./remote.ts";

const Lists = machinesPlugin.table("last-lists", {
	version: 1,
	columns: { machine: str<MachineId>(), answer: json(unknown(), { version: 1 }), readAt: EpochMs },
	key: ["machine"],
	indexes: { by_read: ["readAt", "machine"] },
});

export const LastLists = machinesPlugin.local("last-lists", {
	version: 1,
	params: {},
	members: {
		keep: method(obj({ machine: MachineId, answer: RemoteAnswer })),
		last: method(obj({ machine: MachineId }), union([RemoteAnswer, nul()])),
	},
});

/** More machines than anybody has. */
const MANY = 200;

export function serveLastLists(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LastLists, (_params, self) => {
		const lists = self.table(Lists);
		const things = self.get(Things, {});
		type At = Parameters<typeof self.tx>[1];
		/** Forgets the machines that are no longer there. */
		const forget = async (ctx: At) => {
			const { items } = await self.tx(
				(tx) =>
					tx.page(
						lists,
						query(Lists).orderBy((row) => row.readAt, "asc"),
						MANY,
					),
				ctx,
			);
			const gone: MachineId[] = [];
			// Cast: a machine is a thing.
			for (const { machine } of items)
				if ((await things.nameOf({ thing: machine as ThingId }, ctx)) === null) gone.push(machine);
			if (gone.length > 0)
				await self.tx(async (tx) => {
					for (const machine of gone) tx.delete(lists, { machine });
				}, ctx);
		};
		self.onLive((ctx) => forget(ctx));
		return {
			keep: async ({ machine, answer }, ctx) => {
				await self.tx(async (tx) => void tx.put(lists, { machine, answer, readAt: epochNow() }), ctx);
				await forget(ctx);
				return null;
			},
			last: async ({ machine }, ctx) => {
				await forget(ctx);
				const row = await self.tx((tx) => tx.get(lists, { machine }), ctx);
				// Written by another version: read anew instead.
				if (row === undefined || checkValue(RemoteAnswer, row.answer) !== undefined) return null;
				return row.answer as RemoteAnswer;
			},
		};
	});
}
