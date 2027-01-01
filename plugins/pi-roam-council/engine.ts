// What carries a question through its rounds: every member alone and at once, then each with the others' answers, then
// the one who sums up. Each step is stored before the next. It is held in memory only: when Pi stops in the middle, the
// question is marked as interrupted at the next start, and a person decides whether the calls it lacks are made.

import {
	type Context,
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	str,
	ThingPlace,
	until,
	untilAborted,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { type Answer, type CouncilId, DiscussionId, type Outcome, type Turn } from "./contract.ts";
import { councilFacts } from "./facts.ts";
import type { Reply } from "./own.ts";
import { councilPlugin } from "./plugin.ts";
import { chairPrompt, maxTokensAt, memberPrompt, type Prompt, readAnswer, readOutcome } from "./prompts.ts";
import { closeRoom, openRoom } from "./room.ts";
import { CouncilStore } from "./store.ts";
import { ANSWERS_MIN, answeredIn, dueIn } from "./turn.ts";

const At = obj({ discussion: DiscussionId });

export const Engine = councilPlugin.local("engine", {
	version: 1,
	params: {},
	members: {
		/** Answers once what a stopped Pi left is seen to: no question is stored as under way before. */
		ready: method(obj({})),
		/** Makes the calls that `discussion`'s last question, stored as under way, still lacks. */
		carry: method(At),
		/** Publishes `council`'s row as its discussions stand. */
		show: method(obj({ council: str<CouncilId>() })),
		/** Ends its calls; answers once they are. */
		stop: method(At),
	},
});

type Under = { readonly stop: AbortController; readonly over: Promise<void> };

const DETAIL_MAX = 500;

export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Engine, (_params, self) => {
		const store = self.get(CouncilStore, {});
		const runtime = self.registry(ServerRuntime);
		const under = new Map<DiscussionId, Under>();
		const show = councilFacts(store, self.get(Things, {}));
		let life: Context | undefined;
		const swept = Promise.withResolvers<void>();

		const placeOf = (council: string, context: Context) =>
			runtime.value.host.root(async (root: Ctx<PiRoamPrincipal>) => {
				const { workspace } = await root.get(ThingPlace, { thing: council as never });
				const name = await (await root.get(Things, {})).nameOf({ thing: council as never }, root);
				return { place: await until(workspace, () => true, root), name: nameIn(name) };
			}, context);

		const carry = async (discussion: DiscussionId, stop: AbortSignal, alive: Context): Promise<void> => {
			const found = await store.get({ discussion }, alive);
			const last = found?.turns.at(-1);
			if (found === null || last?.state !== "running") return;
			// Cast: the store keeps the council's id as it was given.
			const council = found.council as CouncilId;
			show(council, alive);
			const before = found.turns.slice(0, -1);
			let turn: Turn = last;
			const save = (fields: Partial<Turn>) => {
				turn = { ...turn, ...fields };
				return store.put({ discussion, turn }, alive);
			};
			const end = async (fields: Partial<Turn>) => {
				await save({ endedAt: epochNow(), ...fields });
				show(council, alive);
			};
			const signal = alive.abortSignal === undefined ? stop : AbortSignal.any([alive.abortSignal, stop]);
			const context = withAbortSignal(signal, alive);
			let room: Awaited<ReturnType<typeof openRoom>> | undefined;
			let session: Parameters<typeof closeRoom>[1] | undefined;

			const call = async (model: ModelChoice, prompt: Prompt): Promise<Called> => {
				const late = AbortSignal.timeout(turn.waitSeconds * 1_000);
				let reply: Reply;
				try {
					reply = await room!.ask(
						{ model, ...prompt, maxTokens: maxTokensAt(model.thinking) },
						withAbortSignal(AbortSignal.any([signal, late]), alive),
					);
				} catch (error) {
					signal.throwIfAborted();
					if (late.aborted) return { ...FAILED, why: "slow" };
					return { ...FAILED, why: "error", detail: wordsOf(error) };
				}
				signal.throwIfAborted();
				const { kind, text, cut, cost } = reply;
				if (kind === "answered") return { state: "done", why: "", detail: "", cut, cost, text };
				if (late.aborted) return { ...FAILED, why: "slow", cost };
				return { ...FAILED, why: text === "" ? "empty" : "error", detail: text.slice(0, DETAIL_MAX), cost };
			};
			const setAnswer = (answer: Answer) =>
				save({
					answers: [
						...turn.answers.filter((each) => each.member !== answer.member || each.round !== answer.round),
						answer,
					].sort((a, b) => a.round - b.round || a.member - b.member),
				});

			try {
				try {
					const { place, name } = await placeOf(found.council, context);
					room = await openRoom(
						runtime.value.host,
						place,
						name,
						(made) => {
							session = made;
							return store.room({ discussion, room: made }, alive);
						},
						alive,
					);
					signal.throwIfAborted();
					await room.ready(
						[...turn.members, turn.chair].map(({ model }) => model),
						context,
					);
				} catch (error) {
					signal.throwIfAborted();
					reportError(`council: discussion ${discussion} could not call its models`, error, alive);
					return void (await end({ state: "failed", why: "room", detail: wordsOf(error) }));
				}
				for (let round = 1; round <= turn.rounds; round++) {
					const due = dueIn(turn, round);
					// Made before any of them answers: in the first round none can know of another.
					const prompts = due.map((member) => memberPrompt(turn, before, member, round));
					for (const member of due) turn = { ...turn, answers: [...turn.answers, asking(member, round)] };
					if (due.length > 0) await save({});
					await Promise.all(
						due.map(async (member, at) => {
							const { text, ...called } = await call(turn.members[member]!.model, prompts[at]!);
							const read = readAnswer(text);
							await setAnswer({ ...asking(member, round), ...read, ...called, cut: read.cut || called.cut });
						}),
					);
					if (answeredIn(turn) < ANSWERS_MIN) return void (await end({ state: "failed", why: "tooFew" }));
				}
				if (turn.outcome?.state !== "done") {
					await save({ outcome: { ...NO_OUTCOME, state: "asking" } });
					const { text, ...called } = await call(turn.chair.model, chairPrompt(turn, before));
					const read = readOutcome(text);
					const outcome: Outcome = { ...read, ...called, cut: read.cut || called.cut };
					if (outcome.state === "failed") return void (await end({ outcome, state: "failed", why: "chair" }));
					await save({ outcome });
				}
				await end({ state: "done" });
			} catch (error) {
				// The server closes: what is stored says it was under way, and the next start says so.
				if (alive.abortSignal?.aborted === true) return;
				if (!stop.aborted) reportError(`council: discussion ${discussion} could not go on`, error, alive);
				await end({
					...unasked(turn),
					...(stop.aborted ? { state: "stopped" } : { state: "failed", why: "room", detail: wordsOf(error) }),
				});
			} finally {
				if (session !== undefined && alive.abortSignal?.aborted !== true) {
					if (await closeRoom(runtime.value.host, session, alive))
						await store.left({ discussion, room: session }, alive);
				}
			}
		};

		const begin = (discussion: DiscussionId) => {
			const alive = life;
			if (alive === undefined || under.has(discussion)) return;
			const stop = new AbortController();
			const over = carry(discussion, stop.signal, alive)
				.catch((error) => {
					if (alive.abortSignal?.aborted !== true) reportError(`council: discussion ${discussion}`, error, alive);
				})
				.finally(() => under.delete(discussion));
			under.set(discussion, { stop, over });
		};

		self.onLive(async (ctx) => {
			const left = await store.open({}, ctx);
			for (const { discussion } of left) {
				const turn = (await store.get({ discussion }, ctx))?.turns.at(-1);
				if (turn?.state !== "running") continue;
				const cut: Turn = { ...turn, ...unasked(turn), state: "interrupted", endedAt: epochNow() };
				await store.put({ discussion, turn: cut }, ctx);
			}
			life = ctx;
			swept.resolve();
			// Also what an outcome from before this plugin said so, or a stopped Pi left unsaid.
			for (const council of await store.councils({}, ctx)) void show(council, ctx);
			for (const { discussion, room } of left) {
				if (room === "") continue;
				if (await closeRoom(runtime.value.host, room, ctx)) await store.left({ discussion, room }, ctx);
			}
			await untilAborted(ctx).finally(() => {
				life = undefined;
			});
		});
		return {
			ready: async () => {
				await swept.promise;
				return null;
			},
			carry: async ({ discussion }) => {
				begin(discussion);
				return null;
			},
			show: async ({ council }) => {
				if (life !== undefined) await show(council, life);
				return null;
			},
			stop: async ({ discussion }) => {
				const found = under.get(discussion);
				found?.stop.abort(new Error("council: stopped"));
				await found?.over;
				return null;
			},
		};
	});
	contribute(host, councilPlugin.id("engine-kept"), (self) => void self.get(Engine, {}));
}

type Called = Pick<Answer, "state" | "why" | "detail" | "cut" | "cost" | "text">;
const FAILED: Called = { state: "failed", why: "error", detail: "", cut: false, cost: 0, text: "" };

const asking = (member: number, round: number): Answer => ({
	...{ member, round, state: "asking", why: "", detail: "", cut: false, cost: 0 },
	...{ position: "", change: "", reason: "", text: "" },
});

const NO_OUTCOME: Outcome = {
	...{ state: "asking", why: "", detail: "", cut: false, cost: 0 },
	...{ answer: "", agreed: "", disputed: "", settle: "" },
};

/** `turn` without the calls that were cut off: they can be made anew. */
const unasked = (turn: Turn): Pick<Turn, "answers" | "outcome"> => ({
	answers: turn.answers.filter(({ state }) => state !== "asking"),
	outcome: turn.outcome?.state === "asking" ? null : turn.outcome,
});

const nameIn = (name: unknown): string => {
	const found = typeof name === "string" ? name : ((name as { name?: string } | null)?.name ?? "");
	return found === "" ? "Council" : `Council: ${found}`.slice(0, 200);
};

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, DETAIL_MAX);
