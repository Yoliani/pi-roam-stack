// The agents' tools: they list what they may see, propose, and archive nothing themselves.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { type SessionId, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentTidy } from "../own.ts";
import { PINNED } from "../selections.ts";
import { type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi.close());

const asAgent = <T>(session: SessionId, act: (own: Awaited<ReturnType<typeof held>>, ctx: never) => Promise<T>) =>
	pi.asServer((ctx) =>
		pi.server().host.root(async (own) => act(await held(own as never), own as never), ctx, {
			principal: { kind: "worker", session },
		}),
	);
const held = (ctx: { get: (type: typeof AgentTidy, params: object) => Promise<unknown> }) =>
	ctx.get(AgentTidy, {}) as Promise<{
		list(args: object, ctx: never): Promise<{ sessions: { session: SessionId; name: string; why: string[] }[] }>;
		check(args: object, ctx: never): Promise<null>;
	}>;

it("lists only what the agents' role lets them see, and nothing that is a person's alone", async () => {
	const [mine, other] = [await pi.session("Agent"), await pi.session("Other")];
	await pi.mark(other, PINNED, true);
	const list = () => asAgent(mine, async (own, ctx) => (await own.list({ place: null, idleDays: 0 }, ctx)).sessions);
	assert.deepEqual(await list(), []);
	await assert.rejects(
		asAgent(mine, (own, ctx) => own.check({ sessions: [other] }, ctx)),
		/no session .* that you can see/,
	);
	await pi.as(pi.owner, async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: pi.place as WorkspaceId }), "share")!;
		await share.setRole({ party: { kind: "agent", session: mine }, role: "viewer" }, ctx);
	});
	assert.deepEqual(
		(await list()).map(({ name, why }) => [name, why]),
		[["Other", []]],
	);
	await asAgent(mine, (own, ctx) => own.check({ sessions: [other] }, ctx));
	await assert.rejects(
		asAgent(mine, (own, ctx) => own.check({ sessions: [mine] }, ctx)),
		/your own session/,
	);
	assert.equal(await pi.archived(other), false);
});

it("refuses people the agents' object and agents the people's", async () => {
	await assert.rejects(pi.as(pi.owner, async (ctx) => void (await ctx.get(AgentTidy, {}))));
});
