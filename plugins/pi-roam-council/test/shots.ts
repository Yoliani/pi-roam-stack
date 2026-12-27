// Pictures of the plugin on a throwaway Pi with scripted models and made-up content:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder]`. Your own Pi is never touched, and no model is asked.
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, ids, openPage, PHONE, person } from "@earendil-works/pi-roam/v1/testing";
import { CouncilKind, type DiscussionId, type Setup } from "../contract.ts";
import { type Rule, ScriptedProvider } from "./models/contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

// No picture says who or where its maker is.
process.env.TZ = "Europe/Madrid";

const folder = resolve(process.argv[2] ?? "/tmp/council-shots");
await mkdir(folder, { recursive: true });
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const QUESTION = "Should our small shop move its checkout into a service of its own before the holidays?";
const LATER = "The other members said";
const RULES: Rule[] = [
	{
		when: "## DISPUTED",
		cost: 0.031,
		answer: `## ANSWER
Don't move it before the holidays. Draw the line inside the code now, and decide about a service in January. Two of three hold this; member B would still start with payments.

## AGREED
- The risk is the date, not the idea: a change in November is hard to take back.
- Whatever comes later, checkout needs a clear boundary and its own tests first.

## DISPUTED
- **Whether to start with payments now.** B says yes: payments fail on their own today, and a small service would contain that. A and C say no: a second deployment brings new ways to fail in the busiest weeks.

## SETTLE
- Count last year's checkout incidents that began in payments. If it was most of them, B's case is strong.
- Find out whether anybody is on call in December.`,
	},
	{
		model: "larch",
		when: LATER,
		cost: 0.021,
		answer:
			"POSITION: Not before the holidays; draw the boundary in the code first.\nCHANGED: no - B's point about payments is real, but it argues for January\n\n- A new service needs its own deployment, alerts and rollback. None of them exists yet.\n- B is right that payments fail alone. A timeout and a retry in the code we have would catch most of it.\n- I agree with C on tests first.",
	},
	{
		model: "heron",
		when: LATER,
		cost: 0.012,
		answer:
			"POSITION: Move only payments, behind a switch, and leave the rest.\nCHANGED: partly - A is right that the whole checkout is too much before December\n\n- I no longer hold that all of checkout should move.\n- Payments are different: they fail on their own, and one switch takes the new path back.\n- I disagree with C that tests must come first for so small a part.",
	},
	{
		model: "quartz",
		when: LATER,
		answer:
			"POSITION: Wait until January, and write the checkout tests now.\nCHANGED: yes - A's list of what a service needs before its first day\n\n- I said a service would be cheap. With deployment, alerts and rollback counted, it isn't.\n- The tests are worth having either way.\n- B's switch helps, but somebody has to watch it in December.",
	},
	{
		model: "larch",
		cost: 0.018,
		ms: 300,
		answer:
			"POSITION: Not before the holidays.\n\nThe date is the risk. A change in November is hard to take back in December.",
	},
	{
		model: "heron",
		cost: 0.009,
		ms: 300,
		answer:
			"POSITION: Yes, move it now while the team is free.\n\nCheckout changes most often, and it blocks every other release.",
	},
	{
		model: "quartz",
		ms: 300,
		answer:
			"POSITION: Yes, a small service is cheap.\n\nIt is a few hundred lines, and the shop has done this before.",
	},
];
const FAILING: Rule[] = [{ model: "quartz", error: "The model is overloaded. Try again later." }, ...RULES];
const SLOW: Rule[] = [
	{ model: "larch", when: LATER, ms: 60_000 },
	{ model: "quartz", when: LATER, ms: 60_000 },
	...RULES,
];

for (const [size, viewport] of [
	["desktop", { ...DESKTOP, width: 1360, height: 900 }],
	["phone", PHONE],
] as const) {
	const temporary = await realpath(await mkdtemp(join(tmpdir(), "council-shots-")));
	const plugins = [
		await pluginCopy(resolve(import.meta.dirname, ".."), temporary),
		await pluginCopy(resolve(import.meta.dirname, "models"), temporary),
	];
	const say = (rules: readonly Rule[]) => writeFile(join(temporary, "rules.json"), JSON.stringify(rules));
	await say(RULES);
	const page = await openPage(
		{
			plugins,
			as: async (server, ctx) => {
				const root = await server.host.root(async (own) => (await own.get(Things, {})).pi({}, own), ctx);
				return person(server, { name: "Ana", in: [root], role: "admin" }, ctx);
			},
			viewport,
			colorScheme: "light",
			allowWarnings: "pictures only",
			idleMs: 60_000,
		},
		context,
	);
	try {
		const { browser, server } = page;
		const by = { kind: "person", person: page.as.person } as const;
		const there = async (what: string) => {
			const end = Date.now() + 30_000;
			while (Date.now() < end) {
				if ((await browser.evaluate(`Boolean(${what})`)) === true) return;
				await wait(150);
			}
			const words = await browser.evaluate("document.body.innerText.slice(0, 600)");
			throw new Error(`not within 30 s: ${what}\nThe page: ${words}\n${browser.errors.join("\n").slice(0, 2_000)}`);
		};
		const shot = async (name: string) => {
			await wait(900);
			await browser.screenshot(join(folder, `${size}-${name}.png`));
		};
		const { root, council } = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const root = await things.pi({}, ctx);
			const made = { workspace: root, name: "Example models", input: { folder: temporary }, by };
			const { thing: provider } = await makeThing(things, ScriptedProvider, made, ctx);
			const seat = (id: string, role: string) => ({
				model: { provider, model: ids.model(id), thinking: "off" as const },
				role,
			});
			const input: Setup = {
				members: [
					seat("larch", "Look for what can go wrong"),
					seat("heron", "Argue for moving fast"),
					seat("quartz", ""),
				],
				chair: { kind: "member", member: 0 },
				rounds: 2,
				waitSeconds: 300,
			};
			const { thing: council } = await makeThing(
				things,
				CouncilKind,
				{ workspace: root, name: "Architecture", input, by },
				ctx,
			);
			return { root, council };
		}, context);
		const link = await server.client(page.as, context);
		const on = <T>(act: (held: Held, ctx: Ctx) => Promise<T>) =>
			link.root(async (ctx) => act(await heldOf(ctx), ctx), context);
		type Ctx = Parameters<Parameters<typeof link.root>[0]>[0];
		const heldOf = (ctx: Ctx) => ctx.get(CouncilKind.contract, { workspace: root, thing: council });
		type Held = Awaited<ReturnType<typeof heldOf>>;
		const put = (question: string) => on(async (held, ctx) => (await held.put!({ question }, ctx)).discussion);
		const at = (discussion?: DiscussionId) =>
			`/at/w/${root}/t/${council}${discussion === undefined ? "" : `/-/${discussion}`}?app=${CodingApp}`;
		const ended = async (discussion: DiscussionId) => {
			for (let turn = 0; turn < 200; turn++) {
				const { rows } = await on((held, ctx) => held.discussions!({}, ctx));
				if (rows.find((row) => row.discussion === discussion)?.state !== "running") return;
				await wait(100);
			}
			throw new Error("the discussion doesn't end");
		};

		const done = await put(QUESTION);
		await ended(done);
		await say(FAILING);
		const missing = await put("Which three pages of our manual should we rewrite first?");
		await ended(missing);
		await say(RULES);

		await page.open(at());
		await there(`document.querySelector("[data-council-discussion]") !== null`);
		await shot("council");
		if (size === "desktop") {
			await browser.click("[data-council-new]");
			await there(`document.querySelector("[data-council-form]") !== null`);
			await shot("new");
			await page.open(`/at/w/${root}/t/${council}/settings`);
			await there(`document.querySelector("[data-council-save]") !== null`);
			await shot("settings");
		}
		await say(SLOW);
		const under = await put("Do we keep our own search, or pay for one?");
		await page.open(at(under));
		await there(
			`document.querySelectorAll('[data-council-member][data-state="done"]').length === 1 && document.querySelectorAll('[data-council-member][data-state="asking"]').length === 2`,
		);
		await shot("under-way");
		await on((held, ctx) => held.stop!({ discussion: under }, ctx));
		await page.open(at(done));
		await there(`document.querySelector("[data-council-outcome]") !== null`);
		await shot("outcome");
		await browser.colorScheme("dark");
		await shot("outcome-dark");
		await browser.colorScheme("light");
		await browser.evaluate(`document.querySelector("[data-council-member]").scrollIntoView({ block: "start" })`);
		await shot("members");
		await page.open(at(missing));
		await there(`document.querySelector("[data-council-member='C']") !== null`);
		await browser.evaluate(
			`[...document.querySelectorAll("button")].find((each) => each.textContent.startsWith("Round 1"))?.click()`,
		);
		await browser.evaluate(`document.querySelector("[data-council-member='C']").scrollIntoView({ block: "center" })`);
		await shot("missing");
		for (const error of [...browser.errors, ...server.errors, ...server.pageErrors])
			console.error(size, String(error));
	} finally {
		await page.close(context);
		await rm(temporary, { recursive: true, force: true });
	}
}
