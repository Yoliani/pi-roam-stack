// What the page tests need the server's process for.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { agentAsks, caseServer } from "@earendil-works/pi-roam/v1/testing";
import { Question } from "./other-machine/contract.ts";

/** Has `session`'s agent ask its people `question`. */
export async function ask(session: SessionId, question: string): Promise<void> {
	await agentAsks(caseServer().host, session, Question, { input: { question }, why: "To go on" }, BACKGROUND_CONTEXT);
}

/** A new folder `name` in This device's home. */
export async function folder(name: string): Promise<string> {
	const path = join(caseServer().home, name);
	await mkdir(path);
	return path;
}

/** Sets one of `person`'s preferences, as their settings do. */
export async function prefer(person: PersonId, key: string, value: unknown): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(MyPreferences, { key: key as never })).set({ version: 1, value }, ctx),
		BACKGROUND_CONTEXT,
		{ principal: { kind: "person", person, name: "Ana" } },
	);
}

/** A new folder `name` in This device's home, a repository whose remote is `url`. */
export async function repository(name: string, url: string): Promise<string> {
	const path = await folder(name);
	await mkdir(join(path, ".git"));
	await writeFile(join(path, ".git/config"), `[remote "origin"]\n\turl = ${url}\n`);
	return path;
}
