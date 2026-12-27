// A Pi that ran 0.1.3, as it was released, opened by this version: its automations, their history and the tools somebody
// switched off are as they were, and reminders can be set beside them.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { type ThingId, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { AutomationTools } from "../contract.ts";
import { automationsPlugin } from "../plugin.ts";
import { fresh, type TestPi, testPi, wake } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi("0.1.3");
});
afterEach(() => pi.close());

/** The switches as 0.1.3 knew them. */
const OldTools = automationsPlugin.thing(
	"tools",
	toolSwitches(["schedule", "propose", "list", "change", "pause", "resume", "remove"], "Automations"),
);
type Ctx = Parameters<Parameters<TestPi["as"]>[1]>[0];
const toolsAt = async (ctx: Ctx) => {
	const things = await ctx.get(ThingsList, { workspace: pi.root, kind: AutomationTools.name, from: "" });
	const { rows } = await until(things.list, (found) => found.rows.length > 0, within("the tools", ctx));
	return { workspace: pi.root, thing: rows[0]!.thing as ThingId as never };
};
const onTools = <T>(act: (tools: Awaited<ReturnType<typeof toolsOf>>, ctx: Ctx) => Promise<T>) =>
	pi.as(pi.owner, async (ctx) => act(await toolsOf(ctx), ctx));
const toolsOf = async (ctx: Ctx) => ctx.get(AutomationTools.contract, await toolsAt(ctx));
const off = () =>
	onTools(async (tools, ctx) => {
		const { disabled } = withTicks(tools, "read")!;
		return until(disabled, () => true, ctx);
	});

it("opens what 0.1.3 stored, unchanged", async () => {
	await pi.defaults(["All quiet."]);
	const session = await pi.makeSession("Desk", {});
	const news = await pi.make({
		target: fresh(pi.place),
		when: { kind: "clock", time: "09:00", days: ["mon", "fri"], zone: "Europe/Madrid" },
	});
	const desk = await pi.make({ name: "Desk", target: wake(session) });
	await pi.onMine(pi.owner, async (mine, ctx) => mine.pause({ automation: desk }, ctx));
	await pi.runNow(news);
	await pi.ended(news);
	await pi.as(pi.owner, async (ctx) => {
		const tools = await ctx.get(OldTools.contract, await toolsAt(ctx));
		await withTicks(tools, "edit")!.switchTool({ tool: "schedule", on: false }, ctx);
	});
	const [list, runs] = [await pi.list(), await pi.runs(news)];
	assert.equal(runs[0]!.answer, "All quiet.");
	await assert.rejects(pi.reminders());

	await pi.upgrade();
	assert.deepEqual(await pi.list(), list);
	assert.deepEqual(await pi.runs(news), runs);
	assert.deepEqual(await off(), ["schedule"]);
	await onTools(async (tools, ctx) => withTicks(tools, "edit")!.switchTool({ tool: "remind-person", on: false }, ctx));
	await pi.remind("Call the bank", { kind: "clock", time: "09:00", days: ["mon"], zone: "Europe/Madrid" });
	await pi.restart();
	assert.deepEqual([...(await off())].sort(), ["remind-person", "schedule"]);
	assert.equal((await pi.reminders()).length, 1);
	assert.deepEqual(await pi.list(), list);
	assert.deepEqual(pi.server().errors, []);
});
