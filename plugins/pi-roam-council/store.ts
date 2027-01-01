// The discussions of every council, one store per Pi. It checks no caller (the things layer does) and starts nothing
// (`engine.ts` does); it decides what may happen once: a discussion has one question under way, and the Pi only so many.

import {
	arr,
	EpochMs,
	epochNow,
	epochOf,
	eq,
	type FacetHost,
	gt,
	int,
	invalid,
	json,
	map,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
	type Tx,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { type CouncilId, DiscussionId, DiscussionRow, RUNNING_MAX, Turn } from "./contract.ts";
import { messages } from "./messages.ts";
import { councilPlugin } from "./plugin.ts";

const Council = str<CouncilId>();
const NO_SESSION = "" as SessionId;
const TITLE_MAX = 200;

const Discussions = councilPlugin.table("discussions", {
	version: 1,
	columns: {
		discussion: DiscussionId,
		council: Council,
		title: str(),
		turns: int(),
		/** Its last question's. */
		state: str(),
		/** The session its calls are made in; `""`: none now. */
		room: SessionId,
		at: EpochMs,
	},
	key: ["discussion"],
	indexes: {
		by_council: ["council", "at", "discussion"],
		by_state: ["state", "at", "discussion"],
		by_room: ["room", "discussion"],
	},
});

const Turns = councilPlugin.table("turns", {
	version: 1,
	columns: { discussion: DiscussionId, turn: int(), data: json(Turn, { version: 1 }) },
	key: ["discussion", "turn"],
});

const Whole = obj({ council: Council, title: str(), room: SessionId, turns: arr(Turn) });
const At = obj({ discussion: DiscussionId });

export const CouncilStore = councilPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** How often each council's discussions changed since the store's start. */
		revisions: map(int()),
		rows: method(obj({ council: Council }), arr(DiscussionRow)),
		/** When its newest finished outcome was; 0: it has none. */
		answered: method(obj({ council: Council }), EpochMs),
		/** Every council with a discussion. */
		councils: method(obj({}), arr(Council)),
		get: method(At, union([Whole, nul()])),
		/** Stores a question as under way: a new discussion's first, or `discussion`'s next. */
		begin: method(obj({ council: Council, discussion: union([DiscussionId, nul()]), turn: Turn }), At),
		/** Stores `discussion`'s last question as under way again. */
		reopen: method(obj({ discussion: DiscussionId, turn: Turn })),
		/** What came of the last question so far. */
		put: method(obj({ discussion: DiscussionId, turn: Turn })),
		/** Its calls are made in session `room`. */
		room: method(obj({ discussion: DiscussionId, room: SessionId })),
		/** Session `room` is gone. */
		left: method(obj({ discussion: DiscussionId, room: SessionId })),
		/** Those under way, and those whose session is still there. */
		open: method(obj({}), arr(obj({ discussion: DiscussionId, room: SessionId }))),
		remove: method(At),
		forget: method(obj({ council: Council })),
	},
});

const PAGE = 200;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CouncilStore, (_params, self) => {
		const discussions = self.table(Discussions);
		const turns = self.table(Turns);
		// A start of its own, so a page from before a restart reads again.
		const from = epochNow() as number;
		const revisions = self.writable<Record<string, number>>({});
		const changed = (council: string) =>
			revisions.set({ ...revisions.value, [council]: (revisions.value[council] ?? from) + 1 });

		// Index `by_council`: the last used first.
		const ofCouncil = (council: CouncilId) =>
			query(Discussions)
				.where((row) => eq(row.council, council))
				.orderBy((row) => row.at, "desc");
		// Index `by_state`: few are.
		const running = query(Discussions)
			.where((row) => eq(row.state, "running"))
			.orderBy((row) => row.at, "asc");
		const turnsOf = (discussion: DiscussionId) =>
			query(Turns)
				.where((row) => eq(row.discussion, discussion))
				.orderBy((row) => row.turn, "asc");

		const every = async (tx: Tx, council: CouncilId) => {
			const found: DiscussionId[] = [];
			let after: string | undefined;
			do {
				const page = await tx.page(discussions, ofCouncil(council), PAGE, after === undefined ? {} : { after });
				found.push(...page.items.map(({ discussion }) => discussion));
				after = page.next;
			} while (after !== undefined);
			return found;
		};
		const drop = async (tx: Tx, discussion: DiscussionId) => {
			for (const { turn } of (await tx.page(turns, turnsOf(discussion), PAGE)).items)
				tx.delete(turns, { discussion, turn });
			tx.delete(discussions, { discussion });
		};
		const checkRoom = async (tx: Tx) => {
			if ((await tx.page(discussions, running, RUNNING_MAX)).items.length < RUNNING_MAX) return;
			throw invalid("args", `council: ${RUNNING_MAX} discussions are under way in this Pi: wait until one ends`, {
				message: messages.message("tooMany", RUNNING_MAX),
			});
		};
		const write = async (discussion: DiscussionId, turn: Turn, tx: Tx) => {
			const row = await tx.get(discussions, { discussion });
			if (row === undefined) return undefined;
			tx.put(turns, { discussion, turn: turn.turn, data: turn });
			tx.update(discussions, { discussion }, { state: turn.state, turns: turn.turn, at: epochNow() });
			return row.council;
		};

		return {
			revisions: self.derive([revisions], ([now]) => now),
			rows: ({ council }, ctx) =>
				self.tx(
					async (tx) =>
						(await tx.page(discussions, ofCouncil(council), PAGE)).items.map(
							// Cast: only this store writes the column.
							({ discussion, title, turns, state, at }) =>
								({ discussion, title, turns, state, at }) as DiscussionRow,
						),
					ctx,
				),
			answered: ({ council }, ctx) =>
				self.tx(async (tx) => {
					let newest = epochOf(0);
					let after: string | undefined;
					do {
						const page = await tx.page(
							discussions,
							ofCouncil(council),
							PAGE,
							after === undefined ? {} : { after },
						);
						for (const { discussion, at } of page.items) {
							// Last used first, and none ended after its last use: the rest are older.
							if (at <= newest) return newest;
							for (const { data } of (await tx.page(turns, turnsOf(discussion), PAGE)).items)
								if (data.state === "done" && data.endedAt > newest) newest = data.endedAt;
						}
						after = page.next;
					} while (after !== undefined);
					return newest;
				}, ctx),
			councils: (_args, ctx) =>
				self.tx(async (tx) => {
					// Index `by_council`.
					const all = query(Discussions).orderBy((row) => row.council, "asc");
					const found = new Set<CouncilId>();
					let after: string | undefined;
					do {
						const page = await tx.page(discussions, all, PAGE, after === undefined ? {} : { after });
						for (const { council } of page.items) found.add(council);
						after = page.next;
					} while (after !== undefined);
					return [...found];
				}, ctx),
			get: ({ discussion }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(discussions, { discussion });
					if (row === undefined) return null;
					const { council, title, room } = row;
					const all = (await tx.page(turns, turnsOf(discussion), PAGE)).items.map(({ data }) => data);
					return { council, title, room, turns: all };
				}, ctx),
			begin: async ({ council, discussion: into, turn }, ctx) => {
				const discussion = into ?? (uuidv7() as DiscussionId);
				await self.tx(async (tx) => {
					await checkRoom(tx);
					const row = into === null ? undefined : await tx.get(discussions, { discussion });
					if (into !== null && row?.council !== council) throw noDiscussion();
					if (row?.state === "running") throw underWay();
					if (row !== undefined && row.turns >= PAGE) throw noDiscussion();
					const number = (row?.turns ?? 0) + 1;
					tx.put(turns, { discussion, turn: number, data: { ...turn, turn: number } });
					tx.put(discussions, {
						discussion,
						council,
						title: row?.title ?? turn.question.trim().split("\n")[0]!.slice(0, TITLE_MAX),
						turns: number,
						state: "running",
						room: NO_SESSION,
						at: turn.at,
					});
					return null;
				}, ctx);
				changed(council);
				return { discussion };
			},
			reopen: async ({ discussion, turn }, ctx) => {
				const council = await self.tx(async (tx) => {
					await checkRoom(tx);
					const row = await tx.get(discussions, { discussion });
					if (row === undefined || row.turns !== turn.turn) throw noDiscussion();
					if (row.state === "running") throw underWay();
					return write(discussion, turn, tx);
				}, ctx);
				if (council !== undefined) changed(council);
				return null;
			},
			put: async ({ discussion, turn }, ctx) => {
				const council = await self.tx((tx) => write(discussion, turn, tx), ctx);
				if (council !== undefined) changed(council);
				return null;
			},
			room: ({ discussion, room }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(discussions, { discussion })) !== undefined)
						tx.update(discussions, { discussion }, { room });
					return null;
				}, ctx),
			left: ({ discussion, room }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(discussions, { discussion }))?.room === room)
						tx.update(discussions, { discussion }, { room: NO_SESSION });
					return null;
				}, ctx),
			open: (_args, ctx) =>
				self.tx(async (tx) => {
					// Index `by_room`.
					const roomed = query(Discussions)
						.where((row) => gt(row.room, NO_SESSION))
						.orderBy((row) => row.room, "asc");
					const found = [
						...(await tx.page(discussions, running, PAGE)).items,
						...(await tx.page(discussions, roomed, PAGE)).items,
					];
					return [...new Map(found.map((row) => [row.discussion, row])).values()].map(({ discussion, room }) => ({
						discussion,
						room,
					}));
				}, ctx),
			remove: async ({ discussion }, ctx) => {
				const council = await self.tx(async (tx) => {
					const row = await tx.get(discussions, { discussion });
					await drop(tx, discussion);
					return row?.council;
				}, ctx);
				if (council !== undefined) changed(council);
				return null;
			},
			forget: ({ council }, ctx) =>
				self.tx(async (tx) => {
					for (const discussion of await every(tx, council)) await drop(tx, discussion);
					return null;
				}, ctx),
		};
	});
}

/** The refusal of a discussion that isn't there, or is another council's: the same, so nobody learns of it. */
export const noDiscussion = () =>
	invalid("args", "council: there is no such discussion in this council", {
		message: messages.message("noDiscussion"),
	});

const underWay = () =>
	invalid("args", "council: its last question is still under way", { message: messages.message("underWay") });
