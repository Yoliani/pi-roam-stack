// A captain on a real server with real session workers and a scripted model: its make, its crew, the reports that wake
// it, and what survives a restart.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type SessionId,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, ids, within } from "@earendil-works/pi-roam/v1/testing";
import { CrewKind } from "../contract.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi.close());

const script = (code: string) => callAnswer("codemode", { code });

const transcript = (session: SessionId) => pi.transcript(session);

const locationOf = async (session: SessionId) => {
	const link = await pi.server().client(pi.owner, context);
	return link.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		return until(agent.location, (location) => location !== null, within("its location", ctx));
	}, context);
};

const chatOf = (captain: Parameters<TestPi["summaryOf"]>[0]) =>
	eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);

it("makes a captain with its chat on the chosen machine and folder, and starts it on its purpose", async () => {
	const model = await pi.model("Captain", ["Plan written."]);
	const captain = await pi.makeCaptain("Web", { purpose: "Look after the web app.", location: pi.at(), model });
	const chat = await chatOf(captain);
	assert.equal((await locationOf(chat))?.folder, pi.folder);
	const said = await eventually("its first answer", async () => {
		const text = await transcript(chat);
		return text.includes("Plan written.") && text;
	});
	assert.match(said, /Look after the web app\./);
	assert.deepEqual(
		(await pi.sessionsIn(captain)).map(({ name }) => name),
		["Web"],
	);
});

it("keeps the face a person picks, and takes nothing that is no picture", async () => {
	const model = await pi.model("Captain", ["ok"]);
	const captain = await pi.makeCaptain("Web", { location: pi.at(), model, face: "drawn:3" });
	await chatOf(captain);
	assert.equal((await pi.summaryOf(captain))?.face, "drawn:3");
	const link = await pi.server().client(pi.owner, context);
	const picture = "data:image/png;base64,iVBORw0KGgo=";
	await link.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: captain, kind: CrewKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the crew", ctx))).rows;
		const crew = await ctx.get(CrewKind.contract, { workspace: captain, thing: idOf(CrewKind, row!)! });
		const edit = withTicks(crew, "edit")!;
		await edit.setFace({ face: "winkfold:doodles/side-eye" }, ctx);
		assert.equal((await pi.summaryOf(captain))?.face, "winkfold:doodles/side-eye");
		await edit.setAbout({ about: "The web app" }, ctx);
		await edit.setFace({ face: picture }, ctx);
		for (const face of [
			"https://example.com/track.png",
			"winkfold:doodles/../side-eye",
			"data:image/svg+xml,<svg/>",
			"winkfold:doodles",
		])
			await assert.rejects(edit.setFace({ face }, ctx));
	}, context);
	// Its line is people's and its own to write, no other agent's.
	const chat = (await pi.summaryOf(captain))!.session!;
	await onCrew(pi, { kind: "worker", session: chat }, chat, async (crew) => {
		assert.equal(withTicks(crew, "edit"), undefined);
	});
	await pi.restart();
	assert.equal((await pi.summaryOf(captain))?.face, picture);
	assert.equal((await pi.summaryOf(captain))?.about, "The web app");
});

it("starts a crew session elsewhere and is woken by its report", async () => {
	const other = ids.folder(join(pi.folder, "other"));
	await mkdir(other);
	const crewModel = await pi.model("Crew", ["Fixed the form, tests pass."]);
	const start = `return await tools.edgardo__captains__crew__start(${JSON.stringify({
		name: "Fix form",
		brief: "Keep the sign-up form's inputs on a 409.",
		folder: other,
		model: crewModel,
	})})`;
	const model = await pi.model("Captain", [
		script(start),
		"Handed out.",
		script(`await tools.edgardo__captains__crew__describe({ about: "The sign-up form" });
			return await tools.edgardo__captains__crew__list({})`),
		"The form is fixed.",
	]);
	const captain = await pi.makeCaptain("Web", { purpose: "Fix the form.", location: pi.at(), model });
	const chat = await chatOf(captain);
	const said = await eventually("the captain's word on the report", async () => {
		const text = await transcript(chat);
		return text.includes("The form is fixed.") && text;
	});
	assert.match(said, /Fixed the form, tests pass\./, "the crew's answer reached the captain");
	assert.match(said, /kind=\\"agent\\"/, "as a message by the crew session");
	const crew = (await pi.sessionsIn(captain)).find(({ name }) => name === "Fix form")!;
	assert.equal((await locationOf(crew.session))?.folder, other);
	assert.match(await transcript(crew.session), /Keep the sign-up form's inputs/);
	assert.equal((await pi.summaryOf(captain))?.about, "The sign-up form");
});

it("takes a session a person makes in its place into the crew", async () => {
	const model = await pi.model("Captain", ["Noted: it is done."]);
	const captain = await pi.makeCaptain("Web", { location: pi.at(), model });
	const chat = await chatOf(captain);
	const crewModel = await pi.model("Crew", ["Done by hand."]);
	const session = await pi.makeSession(captain, "By hand", { model: crewModel });
	await send(session, "Go");
	await eventually("the report", async () => (await transcript(chat)).includes("Done by hand."));
});

it("lets a session's agent with a role at a place make a captain there, on the machine it names", async () => {
	const captainModel = await pi.model("Captain", ["On it."]);
	const make = `return await tools.edgardo__captains__captain__make(${JSON.stringify({
		workspace: pi.root,
		name: "Docs",
		purpose: "Keep the docs current.",
		machine: "This device",
		folder: pi.folder,
		model: captainModel,
	})})`;
	const model = await pi.model("Maker", [script(make), "Made."]);
	const maker = await pi.makeSession(pi.root, "Maker", { model });
	const link = await pi.server().client(pi.owner, context);
	await link.root(async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: pi.root }), "share")!;
		await share.setRole({ party: { kind: "agent", session: maker }, role: "editor" }, ctx);
	}, context);
	await send(maker, "Make a captain for the docs");
	const said = await eventually("the maker's answer", async () => {
		const text = await transcript(maker);
		return text.includes("Made.") && text;
	});
	const captain = (await pi.sessionsIn(pi.root)).find(({ name }) => name === "Docs");
	assert.ok(captain, said.slice(-1500));
	const chat = await chatOf(captain.session);
	assert.equal((await locationOf(chat))?.folder, pi.folder);
	await eventually("its first answer", async () => (await transcript(chat)).includes("On it."));
});

it("tells the captain of a crew session that failed", async () => {
	const model = await pi.model("Captain", ["I see it failed."]);
	const captain = await pi.makeCaptain("Web", { location: pi.at(), model });
	const chat = await chatOf(captain);
	const gone = await pi.model("Gone", ["never"]);
	const session = await pi.makeSession(captain, "Doomed", { model: gone });
	await pi.asServer(async (ctx) => {
		const { Things } = await import("@earendil-works/pi-roam/v1/server");
		await (await ctx.get(Things, {})).remove({ thing: gone.provider }, ctx);
	});
	await send(session, "Go");
	const said = await eventually("the failure", async () => {
		const text = await transcript(chat);
		return text.includes("run failed") && text;
	});
	assert.match(said, /no_model/);
});

it("hears of a crew session's run that a restart interrupted", async () => {
	const model = await pi.model("Captain", ["Noted."]);
	const captain = await pi.makeCaptain("Web", { location: pi.at(), model });
	const chat = await chatOf(captain);
	const crewModel = await pi.model("Crew", [
		callAnswer("bash", { command: "sleep 30" }),
		"Finished after the restart.",
	]);
	const session = await pi.makeSession(captain, "Long", { model: crewModel });
	await send(session, "Go");
	await eventually("the command", async () => (await transcript(session)).includes("sleep 30"));
	await pi.restart();
	// Nobody opens either session: Pi resumes the run, and its report starts the captain.
	await eventually("the report", async () => (await transcript(chat)).includes("Finished after the restart."), 60);
});

it("messages, stops and archives its crew, and hears nothing of its own stop", async () => {
	const crewModel = await pi.model("Crew", ["First.", callAnswer("bash", { command: "sleep 60" }), "never"]);
	const tool = "tools.edgardo__captains__crew__";
	const model = await pi.model("Captain", [
		script(`const { session } = await ${tool}start(${JSON.stringify({ name: "Helper", brief: "Go", model: crewModel })});
			store("session", session); return session`),
		"Started.",
		script(`const session = load("session"); await ${tool}send({ session, message: "Now the long part" });
			for (let i = 0; i < 200; i++) if ((await ${tool}list({})).crew[0].state === "working") break;
			const read = await ${tool}read({ session });
			const { stopped } = await ${tool}stop({ session }); await ${tool}archive({ session });
			return { stopped, first: read.answers.at(-1)?.text, left: (await ${tool}list({})).crew.length }`),
		"All done.",
		"An extra turn.",
	]);
	const captain = await pi.makeCaptain("Web", { purpose: "Try it.", location: pi.at(), model });
	const chat = await chatOf(captain);
	const said = await eventually("the captain's end", async () => {
		const text = await transcript(chat);
		return text.includes("All done.") && text;
	});
	assert.match(said, /\\"stopped\\":true/, said.slice(-2500));
	assert.match(said, /\\"left\\":0/);
	assert.deepEqual(
		(await pi.sessionsIn(captain)).map(({ name }) => name),
		["Web"],
	);
	await new Promise((done) => setTimeout(done, 1_500));
	assert.doesNotMatch(await transcript(chat), /An extra turn/);
});

it("refuses a crew session that tries to direct the crew", async () => {
	const model = await pi.model("Captain", ["ok"]);
	const captain = await pi.makeCaptain("Web", { location: pi.at(), model });
	await chatOf(captain);
	const crewModel = await pi.model("Crew", [
		script(
			`return [typeof tools.edgardo__captains__crew__start, await api("edgardo__captains__crew").catch((e) => String(e))]`,
		),
		"Tried.",
	]);
	const session = await pi.makeSession(captain, "Curious", { model: crewModel });
	await send(session, "Go");
	const said = await eventually("its answer", async () => {
		const text = await transcript(session);
		return text.includes("Tried.") && text;
	});
	assert.doesNotMatch(said, /Starts a crew session/);
});

it("lists and wakes the captain with a reminder set by the version before schedules", async () => {
	await pi.close();
	pi = await testPi({
		"reminders.ts": await readFile(new URL("./old/reminders-v1.txt", import.meta.url), "utf8"),
	});
	const model = await pi.model("Captain", [
		script(`await tools.edgardo__captains__crew__remind({ note: "Look at the docs", minutes: 600, repeat: 60 });
			return await tools.edgardo__captains__crew__remind({ note: "Check the open PRs", minutes: 1 })`),
		"I'll check later.",
		"Checked.",
		script(`return await tools.edgardo__captains__crew__reminders({})`),
		"That one is left.",
	]);
	const captain = await pi.makeCaptain("Janitor", { purpose: "Keep the repo tidy.", location: pi.at(), model });
	const chat = await chatOf(captain);
	await eventually("the reminder set", async () => (await transcript(chat)).includes("I'll check later."));
	await pi.update();
	await eventually("the reminder", async () => (await transcript(chat)).includes("Checked."), 100);
	assert.match(await transcript(chat), /Check the open PRs/);
	await send(chat, "What is to come?");
	const said = await eventually("its list", async () => {
		const text = await transcript(chat);
		return text.includes("That one is left.") && text;
	});
	const listed = said.slice(said.indexOf("What is to come?"));
	assert.match(listed, /Look at the docs.*\\"repeat\\":60/);
	assert.doesNotMatch(listed, /Check the open PRs/, "the one that came is over");
});

it("keeps a reminder on a clock, with its days and time zone, until it is cancelled", async () => {
	const tool = "tools.edgardo__captains__crew__";
	const clock = { note: "Look at the open PRs", time: "09:00", days: ["mon", "fri"], timezone: "Europe/Madrid" };
	const model = await pi.model("Captain", [
		script(`const { reminder, timezone, at } = await ${tool}remind(${JSON.stringify(clock)});
			const { reminders } = await ${tool}reminders({});
			await ${tool}forget({ reminder });
			const mixed = await ${tool}remind({ note: "x", minutes: 5, time: "09:00" }).catch((error) => String(error));
			return { timezone, ahead: at > Date.now(), reminders, left: (await ${tool}reminders({})).reminders.length, mixed }`),
		"Set and cancelled.",
	]);
	const captain = await pi.makeCaptain("Janitor", { purpose: "Keep the repo tidy.", location: pi.at(), model });
	const chat = await chatOf(captain);
	const said = await eventually("the answer", async () => {
		const text = await transcript(chat);
		return text.includes("Set and cancelled.") && text;
	});
	for (const part of [
		/\\"timezone\\":\\"Europe\/Madrid\\",\\"ahead\\":true/,
		/\\"time\\":\\"09:00\\"/,
		/\\"days\\":\[\\"mon\\",\\"fri\\"\]/,
		/\\"left\\":0/,
		/either `minutes`/,
	])
		assert.match(said, part, said.slice(-2500));
});

it("signs its messages to the crew with its name as it is now", async () => {
	const captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", ["ok"]) });
	const chat = await chatOf(captain);
	const crewModel = await pi.model("Crew", ["On it."]);
	const link = await pi.server().client(pi.owner, context);
	await link.root(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "rename")!;
		await place.setName({ name: "Storefront" }, ctx);
	}, context);
	const agent = await pi.server().client({ kind: "worker", session: chat }, context);
	const { session } = await agent.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: chat, kind: CrewKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the crew", ctx))).rows;
		const crew = await ctx.get(CrewKind.contract, { workspace: chat, thing: idOf(CrewKind, row!)! });
		return withTicks(crew, "work")!.start({ name: "One", brief: "Go", model: crewModel }, ctx);
	}, context);
	const said = await eventually("the brief", async () => {
		const text = await transcript(session);
		return text.includes("On it.") && text;
	});
	assert.match(said, /name=\\"Storefront\\"/, said.slice(0, 1500));
});

async function send(session: SessionId, text: string): Promise<void> {
	const { SessionControl } = await import("@earendil-works/pi-roam/v1/sessions");
	await pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: "go" }, ctx);
	});
}
