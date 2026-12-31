// The names of the captain's tools on the lock's list, against the real Captains plugin beside this one, or the one
// `CAPTAINS_DIR` names: one it renames is refused from then on, and shows here first. Skipped where there is none that
// says whose words direct a captain.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { READS } from "../chat/lock.ts";
import { isSince } from "../server/captains.ts";
import { answersIn, REAL, testPi } from "./pi.ts";

const folder = REAL ?? resolve(import.meta.dirname, "../../pi-roam-captains");
const manifest = join(folder, "plugin.json");
const version = existsSync(manifest) ? (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version : "";
const canRun = isSince(version, [0, 16, 0]) && existsSync(join(folder, "node_modules"));

it(
	"names the captain's reading tools as they are called",
	{ skip: !canRun && `Captains ${version} in ${folder}` },
	async () => {
		const own = READS.filter((name) => name.startsWith("edgardo__captains__"));
		assert.equal(own.length, 6);
		const pi = await testPi({ captains: folder });
		try {
			const code = `const all = Object.keys(tools);
return { missing: ${JSON.stringify(own)}.filter((name) => !all.includes(name)), acts: all.includes("edgardo__captains__crew__start") }`;
			const { chat } = await pi.makeCaptain("Names", [callAnswer("codemode", { code }), "End"]);
			await pi.say(chat, "Look");
			const all = await pi.entries(chat, (now) => answersIn(now) === 2);
			const result = JSON.stringify(all.find(({ kind }) => kind === "pi.tool-result")?.model);
			assert.match(result, /missing\W+\[\]/, result);
			assert.match(result, /acts\W+true/, result);
		} finally {
			await pi.close();
		}
	},
);
