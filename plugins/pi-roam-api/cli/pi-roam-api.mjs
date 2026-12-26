#!/usr/bin/env node
// A client of the API plugin for shells and scripts. One file, no dependencies, Node 20 or newer: copy it anywhere.
// `pi-roam-api help` says how; ../docs/http.md has the API itself.

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { text as textOf } from "node:stream/consumers";
import { parseArgs } from "node:util";

const HELP = `pi-roam-api: work with a Pi's sessions from the shell.

  pi-roam-api key                             what your key may do
  pi-roam-api projects
  pi-roam-api sessions [--project P] [--state idle|working|failed] [--limit N]
  pi-roam-api machines P                      the machines of a project
  pi-roam-api models P                        the models of a project
  pi-roam-api start P [MESSAGE] [--name N] [--model PROVIDER/MODEL] [--thinking LEVEL]
                                [--machine M [--folder F]] [--wait]
  pi-roam-api send S MESSAGE [--steer] [--wait]
  pi-roam-api wait S MESSAGE_ID [--for SECONDS]
  pi-roam-api show S                          how a session stands
  pi-roam-api read S [--limit N] [--before N] what was said in it, oldest first
  pi-roam-api stop S

P is a project's id or its name, S a session's id. MESSAGE - reads it from standard input.

  --wait        wait for the agent's answer, at most --for seconds (600)
  --text        print only the answer's words
  --id ID       names what you ask for: asked again with the same ID, it happens once

Set PI_ROAM_API_KEY, or PI_ROAM_API_KEY_FILE to a file that holds it.
PI_ROAM_URL is the Pi's address; without it: http://127.0.0.1:8799

It prints JSON. It ends with 0 when it worked, 1 when it was refused or the agent's run failed or was stopped,
2 for a wrong command, 3 when the answer hadn't come in time.`;

const OPTIONS = {
	project: { type: "string" },
	state: { type: "string" },
	limit: { type: "string" },
	before: { type: "string" },
	name: { type: "string" },
	model: { type: "string" },
	thinking: { type: "string" },
	machine: { type: "string" },
	folder: { type: "string" },
	steer: { type: "boolean" },
	wait: { type: "boolean" },
	for: { type: "string" },
	text: { type: "boolean" },
	id: { type: "string" },
	help: { type: "boolean", short: "h" },
};

/** Ends the program with `message` and exit code `code`. */
class End extends Error {
	constructor(code, message) {
		super(message);
		this.code = code;
	}
}

const wrong = (message) => new End(2, `${message}\nTry: pi-roam-api help`);

/** The Pi's address: a key goes in clear text only to this device. */
function address() {
	const url = new URL(process.env.PI_ROAM_URL || "http://127.0.0.1:8799");
	const here = /^(localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname);
	if (url.protocol !== "https:" && !(url.protocol === "http:" && here))
		throw wrong("PI_ROAM_URL must start with https:// unless it is this device.");
	return `${url.origin}/x/edgardo.api/v1`;
}

function key() {
	const file = process.env.PI_ROAM_API_KEY_FILE;
	const found = (process.env.PI_ROAM_API_KEY || (file ? readFileSync(file, "utf8") : "")).trim();
	if (found === "") throw wrong("Set PI_ROAM_API_KEY or PI_ROAM_API_KEY_FILE.");
	return found;
}

const pause = (seconds) => new Promise((done) => setTimeout(done, seconds * 1_000));

/** How often a request is sent before it is given up. */
const TRIES = 4;

/**
 * Asks the API. A request that got no answer, or was told to wait, is sent again: a post keeps its id, so the Pi acts
 * on it once.
 */
async function ask(method, path, body, id) {
	const headers = { authorization: `Bearer ${key()}` };
	if (method === "POST") Object.assign(headers, { "content-type": "application/json", "idempotency-key": id });
	const init = { method, headers, redirect: "error", ...(body && { body: JSON.stringify(body) }) };
	for (let tried = 1; ; tried++) {
		let answer;
		try {
			answer = await fetch(`${address()}${path}`, init);
		} catch (error) {
			if (tried === TRIES) throw new End(1, `No answer from ${address()}: ${error.cause?.code ?? error.message}`);
			await pause(tried);
			continue;
		}
		if ((answer.status === 429 || answer.status === 503) && tried < TRIES) {
			await answer.body?.cancel();
			await pause(Number(answer.headers.get("retry-after")) || tried);
			continue;
		}
		const said = await answer.text();
		let value;
		try {
			value = JSON.parse(said);
		} catch {
			throw new End(1, `${answer.status}: ${said.slice(0, 200)}`);
		}
		if (!answer.ok) throw new End(1, `${value.error?.code}: ${value.error?.message}`);
		return value;
	}
}

const query = (values) => {
	const given = Object.entries(values).filter(([, value]) => value !== undefined);
	return given.length === 0 ? "" : `?${new URLSearchParams(given)}`;
};

/** The id of the project `said`: by its id, or by a name only one has. */
async function projectOf(said) {
	const { projects } = await ask("GET", "/projects");
	const found = projects.filter(({ id, name }) => id === said || name === said);
	if (found.length === 1) return found[0].id;
	throw new End(
		1,
		found.length === 0 ? `No project "${said}".` : `${found.length} projects are named "${said}": give its id.`,
	);
}

const message = async (said) => (said === "-" ? await textOf(process.stdin) : said);

/** Waits until message `id` of session `session` is over, or `seconds` have passed. */
async function outcome(session, id, seconds) {
	const until = Date.now() + seconds * 1_000;
	for (;;) {
		const left = Math.max(0, Math.min(50, Math.ceil((until - Date.now()) / 1_000)));
		const now = await ask(
			"GET",
			`/sessions/${encodeURIComponent(session)}/messages/${encodeURIComponent(id)}?wait=${left}`,
		);
		if ((now.state !== "queued" && now.state !== "working") || Date.now() >= until) return now;
	}
}

const CODES = { answered: 0, ended: 0, queued: 3, working: 3, failed: 1, stopped: 1 };

/** What each command takes, and does; it answers what to print, and its exit code when that isn't 0. */
const COMMANDS = {
	key: [0, 0, () => ask("GET", "")],
	projects: [0, 0, () => ask("GET", "/projects")],
	sessions: [
		0,
		0,
		async (_args, { project, state, limit }) =>
			ask("GET", `/sessions${query({ project: project && (await projectOf(project)), state, limit })}`),
	],
	machines: [1, 1, async ([project]) => ask("GET", `/projects/${await projectOf(project)}/machines`)],
	models: [1, 1, async ([project]) => ask("GET", `/projects/${await projectOf(project)}/models`)],
	start: [
		1,
		2,
		async ([project, said], options) => {
			const { name, machine, folder, thinking } = options;
			const [provider, ...model] = (options.model ?? "").split("/");
			if (options.model !== undefined && model.length === 0)
				throw wrong("--model is PROVIDER/MODEL, as `models` lists them.");
			if (folder !== undefined && machine === undefined) throw wrong("--folder needs --machine.");
			if (options.wait && said === undefined) throw wrong("--wait needs a message.");
			const body = {
				project: await projectOf(project),
				...(name && { name }),
				...(said !== undefined && { message: await message(said) }),
				...(options.model && { model: { provider, model: model.join("/"), ...(thinking && { thinking }) } }),
				...(machine && { location: { machine, ...(folder && { folder }) } }),
			};
			const made = await ask("POST", "/sessions", body, options.id ?? randomUUID());
			return options.wait ? waited(made.session, made.message, options) : made;
		},
	],
	send: [
		2,
		2,
		async ([session, said], options) => {
			const body = { text: await message(said), ...(options.steer && { whenBusy: "steer" }) };
			const path = `/sessions/${encodeURIComponent(session)}/messages`;
			const sent = await ask("POST", path, body, options.id ?? randomUUID());
			return options.wait ? waited(session, sent.message, options) : { session, ...sent };
		},
	],
	wait: [2, 2, ([session, id], options) => waited(session, id, options)],
	show: [1, 1, ([session]) => ask("GET", `/sessions/${encodeURIComponent(session)}`)],
	read: [
		1,
		1,
		([session], { limit, before }) =>
			ask("GET", `/sessions/${encodeURIComponent(session)}/messages${query({ limit, before })}`),
	],
	stop: [1, 1, ([session]) => ask("POST", `/sessions/${encodeURIComponent(session)}/stop`, {}, randomUUID())],
};

async function waited(session, id, options) {
	const seconds = Number(options.for ?? 600);
	if (!(seconds >= 0)) throw wrong("--for is a number of seconds.");
	const now = await outcome(session, id, seconds);
	process.exitCode = CODES[now.state] ?? 1;
	return { session, message: id, ...now, id: undefined };
}

async function main() {
	let parsed;
	try {
		parsed = parseArgs({ options: OPTIONS, allowPositionals: true });
	} catch (error) {
		throw wrong(error.message);
	}
	const { values, positionals } = parsed;
	const [command, ...args] = positionals;
	if (values.help || command === undefined || command === "help") return console.log(HELP);
	if (!Object.hasOwn(COMMANDS, command)) throw wrong(`No command "${command}".`);
	const [least, most, act] = COMMANDS[command];
	if (args.length < least || args.length > most)
		throw wrong(`"${command}" takes ${least === most ? least : `${least} or ${most}`} arguments; quote a message.`);
	const value = await act(args, values);
	if (values.text && "state" in value) {
		if (value.answer !== undefined) console.log(value.answer);
		else console.error(`pi-roam-api: ${value.state}${value.reason ? ` (${value.reason})` : ""}`);
	} else console.log(JSON.stringify(value, null, 2));
}

main().catch((error) => {
	console.error(`pi-roam-api: ${error.message}`);
	process.exitCode = error.code === undefined || typeof error.code !== "number" ? 1 : error.code;
});
