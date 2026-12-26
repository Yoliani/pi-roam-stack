// Named shells on a real server, and over an ssh that stands in for the real one: it takes ssh's own arguments and runs
// what it is given on this machine.
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { Running } from "../own.ts";
import { driver, Listener, lineFor, type Said } from "../shell-lines.ts";
import { eventually, MAIN, script, type TestPi, TOOLS, testPi } from "./pi.ts";

let pi: TestPi;
let bin: string;
const path = process.env.PATH;
before(async () => {
	bin = await mkdtemp(join(tmpdir(), "shell-ssh-"));
	await writeFile(
		join(bin, "ssh"),
		`#!/bin/bash
printf '%s\\n' "$@" | head -n 9 > ${bin}/args
while [ "$1" != "--" ]; do shift; done
[ "$2" = refuses ] && { echo "ana@refuses: Permission denied (publickey)." >&2; exit 255; }
cd / && exec sh -c "$3"
`,
	);
	await chmod(join(bin, "ssh"), 0o755);
	process.env.PATH = `${bin}:${path}`;
	pi = await testPi();
});
after(async () => {
	process.env.PATH = path;
	await pi?.close();
	await rm(bin, { recursive: true, force: true });
});

const open = (session: SessionId, name: string, host?: string) =>
	pi.asAgent(session, (own, ctx) =>
		own.open(
			{
				name,
				location: { machine: pi.machine, folder: pi.folder },
				conversation: MAIN,
				...(host === undefined ? {} : { host }),
			},
			ctx,
		),
	);
const send = (session: SessionId, name: string, command: string, ms = 10_000) =>
	pi.asAgent(session, (own, ctx) => own.send({ name, command, ms }, ctx));
const look = (session: SessionId, name: string, n: number, ms: number, leaves = false) =>
	pi.asAgent(session, (own, ctx) => own.look({ name, n, ms, leaves, conversation: MAIN }, ctx));

it("keeps folder, variables and functions, and answers each command with its own output and exit code", async () => {
	const session = await pi.makeSession("Keeps");
	await mkdir(join(pi.folder, "sub"));
	assert.deepEqual(await open(session, "work"), { name: "work", host: "", folder: pi.folder, busy: "" });
	const first = await send(session, "work", "cd sub; export A='it'\\''s'; f() { echo \"f $1\"; }");
	assert.deepEqual([first.state, first.exitCode, first.output], ["done", 0, ""]);
	assert.equal(first.folder, join(pi.folder, "sub"));
	assert.equal((await send(session, "work", 'echo "$A"; f é🎉; pwd')).output, `it's\nf é🎉\n${pi.folder}/sub`);
	for (const code of [0, 1, 7, 127, 255])
		assert.equal((await send(session, "work", `printf x; (exit ${code})`)).exitCode, code);
	const lines = await send(session, "work", "cat <<'X'\none\n  $two\nX\nfalse");
	assert.deepEqual([lines.output, lines.exitCode], ["one\n  $two", 1]);
	const long = "é".repeat(12_000);
	assert.equal((await send(session, "work", `echo ${long} | wc -m`)).output.trim(), "12001");
	await assert.rejects(open(session, "work"), /a shell named work is open already/);
});

it("isn't held up by a command that reads, one half quoted, or one that prints the shell's words", async () => {
	const session = await pi.makeSession("Reads");
	await open(session, "work");
	const cat = await send(session, "work", 'cat; read -r x; echo "[$x]"');
	assert.deepEqual([cat.state, cat.output, cat.exitCode], ["done", "[]", 0]);
	const half = await send(session, "work", "echo 'half");
	assert.equal(half.state, "done");
	assert.notEqual(half.exitCode, 0);
	const forged = await send(
		session,
		"work",
		"printf '\\036guess end \\0371\\0370\\037/\\037\\036'; exit_code=3; (exit 3)",
	);
	assert.deepEqual([forged.state, forged.exitCode], ["done", 3]);
	assert.equal((await send(session, "work", "yes | head -c 3000000")).isCut, true);
	assert.equal((await send(session, "work", "echo fine")).output, "fine");
});

it("goes on past its wait, takes no other meanwhile, can be interrupted, and says when it closed", async () => {
	const session = await pi.makeSession("Long");
	await open(session, "work");
	const slow = await send(session, "work", "echo begun; sleep 100; echo never", 700);
	assert.deepEqual([slow.state, slow.output, slow.exitCode], ["running", "begun", null]);
	await assert.rejects(send(session, "work", "true"), /work still runs: echo begun/);
	await pi.asAgent(session, (own, ctx) => own.interrupt({ name: "work", n: slow.n }, ctx));
	assert.equal((await look(session, "work", slow.n, 5_000)).state, "done");
	assert.equal((await send(session, "work", "echo after")).output, "after");
	const left = await send(session, "work", "echo bye; exit 4");
	assert.deepEqual([left.state, left.output], ["closed", "bye"]);
	await assert.rejects(send(session, "work", "true"), /no shell named work is open/);
	await open(session, "work");
	await pi.asAgent(session, (own, ctx) => own.close({ name: "work" }, ctx));
	assert.deepEqual((await pi.asAgent(session, (own, ctx) => own.list({}, ctx))).shells, []);
});

it("opens at most four, and one at rest doesn't count as something that runs", async () => {
	const session = await pi.makeSession("Four");
	for (const name of ["a", "b", "c", "d"]) await open(session, name);
	await assert.rejects(open(session, "e"), /4 shells are open/);
	const among = () => pi.asServer(async (ctx) => (await ctx.get(Running, {})).among({ sessions: [session] }, ctx));
	assert.deepEqual(await among(), []);
	await send(session, "a", "sleep 30", 200);
	assert.deepEqual(await among(), [session]);
	const { commands } = await pi.asPerson(pi.owner, session, (own, ctx) => own.list({}, ctx));
	assert.deepEqual(commands.map(({ shell }) => shell!.busy).sort(), ["", "", "", "sleep 30"]);
	await pi.archive(session);
	await eventually("all closed", async () =>
		pi.store(async (store, ctx) => !(await store.held({}, ctx)).some((row) => row.session === session)),
	);
});

it("keeps a shell and what runs in it while Pi restarts", async () => {
	const session = await pi.makeSession("Restart");
	await open(session, "work");
	await send(session, "work", "KEPT=yes; cd /usr");
	const slow = await send(session, "work", "sleep 5; echo late; (exit 6)", 200);
	await look(session, "work", slow.n, 0, true);
	await pi.restart();
	const row = await eventually("the end of it among the commands", async () => {
		const { commands } = await pi.asAgent(session, (own, ctx) => own.list({}, ctx)).catch(() => ({ commands: [] }));
		return commands.find(({ id }) => id.startsWith("sent_"));
	});
	assert.deepEqual([row.command, row.exitCode], ["work: sleep 5; echo late; (exit 6)", 6]);
	assert.equal((await pi.read(session, row.id)).output, "late");
	assert.equal((await send(session, "work", 'echo "$KEPT $PWD"')).output, "yes /usr");
});

it("goes over ssh with the person's own settings, asks nothing, and takes no option for a host", async () => {
	const session = await pi.makeSession("Ssh");
	assert.equal((await open(session, "far", "ana@box")).folder, "/");
	assert.deepEqual((await readFile(join(bin, "args"), "utf8")).split("\n").slice(0, 7), [
		"-tt",
		"-e",
		"none",
		"-o",
		"BatchMode=yes",
		"--",
		"ana@box",
	]);
	await send(session, "far", "cd /usr; B='q \"x\"'");
	assert.equal((await send(session, "far", 'echo "$B" $PWD')).output, 'q "x" /usr');
	const slow = await send(session, "far", "sleep 60", 300);
	await pi.asAgent(session, (own, ctx) => own.interrupt({ name: "far", n: slow.n }, ctx));
	assert.equal((await look(session, "far", slow.n, 5_000)).state, "done");
	await assert.rejects(open(session, "refused", "refuses"), /did not open:\nana@refuses: Permission denied/);
	for (const host of ["-oProxyCommand=touch /tmp/x", "-v", "a b"]) await assert.rejects(open(session, "bad", host));
	const rows = await pi.store((store, ctx) => store.ofSession({ session }, ctx));
	assert.deepEqual(
		rows.map(({ command }) => command),
		["far (ssh ana@box)"],
	);
});

it("gives an agent the shell's tools, and tells it of a command it didn't wait for", async () => {
	const code = `
		await ${TOOLS}open({ name: "work" });
		const one = await ${TOOLS}send({ name: "work", command: "cd /usr; echo here; (exit 2)" });
		const two = await ${TOOLS}send({ name: "work", command: "sleep 3; echo at last", seconds: 1 });
		return [one.output, one.exitCode, one.folder, two.state].join("|");`;
	const model = await pi.model("Shells", [script(code), "Sent.", "Seen."]);
	const session = await pi.makeSession("Shells", { model });
	await pi.say(session, "Go");
	const said = await eventually("the answer", async () => {
		const text = await pi.transcript(session);
		return text.includes("Seen.") && text;
	});
	assert.match(said, /here\|2\|\/usr\|running/);
	assert.match(said, /<line>work: sleep 3; echo at last<\/line>/);
	assert.match(said, /<untrusted-output>\\nat last\\n<\/untrusted-output>/);
});

it("interrupts the command when a person stops the agent", async () => {
	const code = `await ${TOOLS}open({ name: "work" }); return await ${TOOLS}send({ name: "work", command: "sleep 50" });`;
	const session = await pi.makeSession("Stopped", { model: await pi.model("Stopped", [script(code), "Never."]) });
	await pi.say(session, "Go");
	const busy = async () =>
		(await pi.asAgent(session, (own, ctx) => own.list({}, ctx))).shells.map((shell) => shell.busy).join();
	await eventually("its command", async () => (await busy()) === "sleep 50");
	await pi.stopAgent(session);
	await eventually("the shell at rest", async () => (await pi.shells(session))[0]?.busy === "");
});

it("concludes nothing before the last character of what the shell says has come", () => {
	const text =
		"\u001eword begin\u001f3\u001fls\u001f\u001ea\u001ebc\n\u001eword end\u001f3\u001f127\u001f/usr\u001f\u001e";
	// The driver puts a space after the word; the fields follow it.
	const whole = text.replaceAll("word begin", "word begin").replaceAll("word end", "word end");
	const join_ = (said: Said[]) =>
		said.reduce<Said[]>((all, one) => {
			const last = all.at(-1);
			if (one.kind === "text" && last?.kind === "text")
				all[all.length - 1] = { kind: "text", text: last.text + one.text };
			else all.push(one);
			return all;
		}, []);
	const expected = [
		{ kind: "begin", n: 3, command: "ls" },
		{ kind: "text", text: "a\u001ebc\n" },
		{ kind: "end", n: 3, exit: "127", folder: "/usr" },
	];
	for (let cut = 0; cut <= whole.length; cut++) {
		const listener = new Listener("word");
		assert.deepEqual(join_([...listener.take(whole.slice(0, cut)), ...listener.take(whole.slice(cut))]), expected);
	}
	assert.equal(lineFor(2, "a'b\\c\nd\t\u0003"), "2 $'a\\'b\\\\c\\012d\\011\\003'\n");
	assert.ok(!driver("word").includes("${"));
});
