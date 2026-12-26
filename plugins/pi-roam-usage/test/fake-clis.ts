// Stand-ins for the three CLIs, in a folder to put first on PATH. `FAKE_USAGE` says how they behave.
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const SCRIPT = `
const [, , name, ...args] = process.argv;
const mode = process.env.FAKE_USAGE ?? "ok";
const say = (value) => console.log(JSON.stringify(value));
const at = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
if (mode === "hang") {
	if (process.env.FAKE_PID) require("node:fs").writeFileSync(process.env.FAKE_PID, String(process.pid));
	setInterval(() => {}, 1000);
}
else if (mode === "odd") say({ type: "control_response", id: 1, error: "?" });
else if (name === "agy") {
	if (mode === "signed-out") { console.error("Error: Please sign in first"); process.exit(1); }
	if (mode === "old") { console.error('unexpected argument "usage"'); process.exit(1); }
	say({ status: "SUCCESS", command: { name: "usage", data: { groups: [
		{ name: "Gemini Models", buckets: [
			{ id: "gemini-weekly", window: "weekly", remaining_fraction: 0.38, reset_time: at(114) },
			{ id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: at(5) } ] },
		{ name: "Claude and GPT models", buckets: [
			{ id: "3p-weekly", window: "weekly", remaining_fraction: 0.93, reset_time: at(138) },
			{ id: "3p-5h", window: "5h", remaining_fraction: 1 } ] } ] } } });
} else if (args[0] === "auth") say({ loggedIn: mode !== "signed-out" });
else if (mode === "crash") { console.error("boom"); process.exit(3); }
else require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
	const message = JSON.parse(line);
	if (name === "claude") {
		const reply = (response) => say({ type: "control_response", response: { request_id: message.request_id, ...response } });
		if (message.request.subtype === "initialize") return reply({ subtype: "success", response: {} });
		if (mode === "old") return reply({ subtype: "error", error: "Unsupported control request subtype: get_usage" });
		reply({ subtype: "success", response: mode === "ok"
			? { subscription_type: "max", rate_limits_available: true, rate_limits: {
				five_hour: { utilization: 91.5, resets_at: at(1.2) }, seven_day: { utilization: 78, resets_at: at(105) },
				model_scoped: [{ display_name: "Fable", utilization: 0, resets_at: at(105) }] } }
			: { rate_limits_available: false, rate_limits: null } });
	} else if (message.method === "initialize") { console.log("not json"); say({ method: "configWarning", params: {} }); say({ id: 1, result: {}, error: null }); }
	else if (message.id === 2) say(mode === "signed-out"
		? { id: 2, error: { code: -32600, message: "codex account authentication required to read rate limits" } }
		: { id: 2, result: { rateLimits: { planType: "plus", primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: Date.parse(at(3)) / 1000 },
			secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: Date.parse(at(80)) / 1000 } } } });
});
`;

/** Writes the stand-ins into `folder` and answers it. */
export async function fakeClis(folder: string): Promise<string> {
	await mkdir(folder, { recursive: true });
	await writeFile(join(folder, "fake.cjs"), SCRIPT);
	for (const name of ["claude", "codex", "agy"]) {
		const file = join(folder, name);
		await writeFile(file, `#!/bin/sh\nexec "${process.execPath}" "${folder}/fake.cjs" ${name} "$@"\n`);
		await chmod(file, 0o755);
	}
	return folder;
}
