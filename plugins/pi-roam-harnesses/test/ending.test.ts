// The plugin ends (an update, a stop of Pi) while a harness conversation is told to its readers.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ConversationKind } from "../contract.ts";
import { Runs } from "../runs.ts";
import { asServer, eventually, file, folder, home, log, owner, plugin, restart, script, t } from "./engine-pi.ts";

it("ends quietly while a conversation speaks", async () => {
	// Told at nearly every moment, so that the end falls on one.
	const edited = join(plugin, "runs.ts");
	const source = await readFile(edited, "utf8");
	await writeFile(edited, source.replace("const TELL_MS = 100;", "const TELL_MS = 1;"));
	await t.apply(context);
	const steps = Array.from({ length: 8_000 }, (_, at) => ({ say: `word ${at} ` }));
	const text = script([...steps, { hold: file("never") }]);
	// What it throws in a timer fails this test.
	for (let count = 1; count <= 12; count++) {
		await asServer(async (ctx) => {
			const by = { kind: "person", person: owner.person } as const;
			const input = { harness: "codex", folder } as const;
			const made = { workspace: home, name: "Talk", input, by };
			const { thing } = await makeThing(await ctx.get(Things, {}), ConversationKind, made, ctx);
			await (await ctx.get(Runs, {})).prompt({ conversation: thing, workspace: home, text }, ctx);
		});
		await eventually(async () => (await log()).filter(({ method }) => method === "session/prompt").length === count);
		await restart();
	}
	await writeFile(edited, source);
});
