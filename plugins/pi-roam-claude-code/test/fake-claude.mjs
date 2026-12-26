#!/usr/bin/env node
// A stand-in for `claude -p` answering requests: it acknowledges replayed history, sends one request to the relay for
// the frame that asks, and reports the turn's result. `FAKE_CLAUDE_DEAF`: it stops reading after the first frame.
import { closeSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const out = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
if (args[0] === "auth") {
	out({ loggedIn: true, subscriptionType: "max", authMethod: "oauth" });
	process.exit(0);
}
readFileSync(args[args.indexOf("--system-prompt-file") + 1], "utf8");
const messages = [];
for await (const line of createInterface({ input: process.stdin })) {
	const { uuid, shouldQuery, message } = JSON.parse(line);
	messages.push({ role: message.role, content: message.content });
	if (message.role === "assistant" || shouldQuery === false) {
		if (process.env.FAKE_CLAUDE_DEAF) {
			closeSync(0);
			setTimeout(() => process.exit(1), 300);
		}
		if (shouldQuery === false) out({ type: "result", subtype: "success", num_turns: 0, user_message_uuids: [uuid] });
		continue;
	}
	const response = await fetch(`${process.env.ANTHROPIC_BASE_URL}/v1/messages`, {
		method: "POST",
		body: JSON.stringify({ model: args[args.indexOf("--model") + 1], messages }),
	});
	await response.text();
	const failed = response.status !== 200;
	out({
		type: "result",
		subtype: failed ? "error_during_execution" : "success",
		is_error: failed,
		num_turns: 1,
		user_message_uuids: [uuid],
	});
}
