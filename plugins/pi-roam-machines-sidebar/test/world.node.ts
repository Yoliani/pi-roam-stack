// What the page tests need the server's process for.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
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
