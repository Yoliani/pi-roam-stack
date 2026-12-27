// A captain's Decisions: how a line is added and found, and on a real server with real workers, who adds them, what they
// link to, and that a captain from before gets them with nothing lost.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type SessionId, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { CrewKindV8 } from "../contract.ts";
import { matching, withNewest } from "../decisions.ts";
import { CaptainStore } from "../store.ts";
import { captainText, DECISIONS } from "../texts.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

const applied = (markdown: string, added: string) => {
	const edit = withNewest(markdown, added);
	assert.equal(markdown.split(edit.old).length, 2, "what it replaces stands there once");
	return markdown.replace(edit.old, () => edit.new);
};

it("puts a decision before the others, whatever people made of the page", () => {
	assert.equal(applied(DECISIONS.markdown, "- **One**"), `${DECISIONS.markdown}- **One**\n`);
	assert.equal(applied("Mine\n\n- a\n- b\n", "- $& c"), "Mine\n\n- $& c\n- a\n- b\n");
	assert.equal(applied("- a\n- b", "- c"), "- c\n- a\n- b");
	assert.equal(applied("no line yet", "- c"), "no line yet\n- c\n");
	assert.equal(applied("x\n- a\nx\n", "- c"), "x\n- c\n- a\nx\n");
});

it("finds a decision by its words in any form, the best match first, and never the whole page", () => {
	const all = [
		"- **Keep the inputs after a 409** (2026-05-01, [Checkout](http://x/at/w/keep))",
		"- **Deploy on Mondays**",
	];
	assert.deepEqual(matching(all, "deploying"), [all[1]]);
	assert.deepEqual(matching(all, "Should inputs be kept, or keep them on monday?"), all);
	assert.deepEqual(matching(all, "colour"), []);
	assert.deepEqual(matching(all, ""), all);
	assert.deepEqual(matching([all[0]!], "http"), [], "not by its link");
	const many = Array.from({ length: 200 }, (_, at) => `- **${at}** ${"word ".repeat(200)}`);
	assert.ok(matching(many, "word").join("").length <= 6_000);
	assert.equal(
		matching(
			many.map((each) => each.slice(0, 20)),
			"",
		).length,
		15,
	);
});

describe("on a server", () => {
	let pi: TestPi;
	let captain: WorkspaceId;
	let chat: SessionId;
	const begin = async (script: string[] = []) => {
		captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", script) });
		chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
	};
	beforeEach(async () => {
		pi = await testPi();
	});
	afterEach(() => pi.close());

	const work = <T>(
		act: (
			crew: NonNullable<ReturnType<typeof workOf>>,
			ctx: Parameters<Parameters<typeof onCrew>[3]>[1],
		) => Promise<T>,
		as = chat,
	) => onCrew(pi, { kind: "worker", session: as }, as, (crew, ctx) => act(workOf(crew)!, ctx));
	const workOf = (crew: Parameters<Parameters<typeof onCrew>[3]>[0]) => withTicks(crew, "work");
	const row = () => pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).of({ captain }, ctx));
	const onPage = <T>(act: (page: Page, ctx: Parameters<Parameters<typeof onCrew>[3]>[1]) => Promise<T>) =>
		pi.asServer(async (ctx) => {
			const thing = (await (await ctx.get(CaptainStore, {})).of({ captain }, ctx))!.decisions;
			assert.ok(thing !== "");
			return act((await ctx.get(DocumentKind.contract, { workspace: captain, thing })) as Page, ctx);
		});
	type Page = {
		readText(args: object, ctx: unknown): Promise<{ markdown: string }>;
		writeText(args: { markdown: string }, ctx: unknown): Promise<unknown>;
	};
	const text = () => onPage(async (page, ctx) => (await page.readText({}, ctx)).markdown);

	it("adds a decision once, with its day, its reason and a link to its chat, and finds it", async () => {
		await begin();
		assert.equal(await eventually("the page", async () => (await row())?.decisions && text()), DECISIONS.markdown);
		await work((crew, ctx) => crew.decide({ what: "Keep the inputs\nafter a 409", why: "People lost them." }, ctx));
		await work((crew, ctx) => crew.decide({ what: "Keep the inputs after a 409" }, ctx));
		const [line, ...others] = (await text()).slice(DECISIONS.markdown.length).split("\n").filter(Boolean);
		assert.deepEqual(others, []);
		const link = String.raw`\[Web\]\(http://[^)]+/at/w/${chat}\)`;
		assert.match(
			line!,
			new RegExp(
				String.raw`^- \*\*Keep the inputs after a 409\*\* People lost them\. \(\d{4}-\d\d-\d\d, ${link}\)$`,
			),
		);
		await work((crew, ctx) => crew.decide({ what: "Deploy on Mondays" }, ctx));
		const found = await work((crew, ctx) => crew.lookUp({ about: "inputs" }, ctx));
		assert.deepEqual([found.decisions, found.total], [[line], 2]);
		assert.match((await work((crew, ctx) => crew.lookUp({ about: "" }, ctx))).decisions[0]!, /Deploy on Mondays/);
	});

	it("keeps what people write there, and stays away once they deleted it", async () => {
		await begin();
		await eventually("the page", async () => (await row())?.decisions);
		await onPage((page, ctx) => page.writeText({ markdown: "# Ours\n\n- By hand\n" }, ctx));
		await work((crew, ctx) => crew.decide({ what: "By the captain" }, ctx));
		assert.match(await text(), /^# Ours\n\n- \*\*By the captain\*\*.*\n- By hand\n$/);
		const { decisions } = (await row())!;
		await pi.asServer(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "move")!;
			await place.removeThing({ thing: decisions as never }, ctx);
		});
		await assert.rejects(
			work((crew, ctx) => crew.decide({ what: "Again" }, ctx)),
			/a person deleted your Decisions/,
		);
		await pi.restart();
		assert.equal((await row())?.decisions, decisions, "and none is made anew");
	});

	it("takes decisions from the captain alone, and names no chat it wasn't let in on", async () => {
		await begin();
		const member = await pi.makeSession(captain, "Member", { model: null });
		const elsewhere = await pi.makeSession(pi.root, "A private matter", { model: null });
		await assert.rejects(
			work((crew, ctx) => crew.decide({ what: "Mine" }, ctx), member),
			/only the captain's own agent/,
		);
		for (const tag of [{}, { tag: 3 }])
			await assert.rejects(
				work((crew, ctx) => crew.decide({ what: "There", chat: elsewhere, ...tag }, ctx)),
				/no role there/,
			);
		assert.doesNotMatch(await text(), /private matter/);
		await work((crew, ctx) => crew.decide({ what: "In the crew", chat: member }, ctx));
		assert.match(await text(), new RegExp(`\\[Member\\]\\([^)]*${member}\\)`));
	});

	it("gives a captain from before its Decisions at the next start, with its other documents as they were", async () => {
		await begin();
		const before = await eventually("its row", async () => {
			const now = await row();
			return now !== null && now.decisions !== "" && now;
		});
		// As the version before left it: a captain without them.
		await pi.asServer(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "move")!;
			await place.removeThing({ thing: before.decisions as never }, ctx);
			await (await ctx.get(CaptainStore, {})).setDecisions({ captain, decisions: "" as never }, ctx);
		});
		await pi.restart();
		const after = await eventually("its Decisions", async () => {
			const now = await row();
			return now !== null && now.decisions !== "" && now;
		});
		assert.deepEqual({ ...after, decisions: "" }, { ...before, decisions: "" });
		assert.equal(await text(), DECISIONS.markdown);
	});

	it("is the captain's own tool, and its prompt names the page without what is in it", async () => {
		await begin([
			callAnswer("codemode", {
				code: `await tools.edgardo__captains__crew__decide({ what: "Ship it on Friday" });
return await tools.edgardo__captains__crew__decisions({ about: "ship" });`,
			}),
			"Noted.",
		]);
		await pi.asServer(async (ctx) => {
			const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
			await (await ctx.get(SessionControl, { session: chat })).send(
				{ text: "We ship on Friday", author, requestId: "go" },
				ctx,
			);
		});
		const said = await eventually("its answer", async () => {
			const now = await pi.transcript(chat);
			return now.includes("Noted.") && now;
		});
		assert.match(said, /total\\*":1/);
		const files = { rules: "r", crewRules: "c", plan: "p" } as never;
		assert.ok(captainText(files, 4, [], "d" as never).length - captainText(files, 4).length < 400);
	});

	it("goes on serving a session still on version 8", async () => {
		await begin();
		await onCrew(pi, { kind: "worker", session: chat }, chat, async (_crew, ctx, where) => {
			const old = withTicks(await ctx.get(CrewKindV8.contract, where), "work")!;
			assert.deepEqual((await old.list({}, ctx)).crew, []);
		});
	});
});
