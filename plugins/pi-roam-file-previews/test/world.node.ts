// What the page tests need of the test process: files on this device, and messages that carry them.
import { mkdir, mkdtemp, realpath, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type SessionId,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";

type Person = { readonly person: PersonId; readonly name: string };
export type Seeded = { readonly machine: string; readonly folder: string };

/** Puts `files` (base64, by name) in a new folder on this device; `sizes`: files of that many zero bytes. */
export async function seed(files: Record<string, string>, sizes: Record<string, number>): Promise<Seeded> {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "previews-page-files-")));
	for (const [name, content] of Object.entries(files)) {
		await mkdir(dirname(join(folder, name)), { recursive: true });
		await writeFile(join(folder, name), Buffer.from(content, "base64"));
	}
	for (const [name, size] of Object.entries(sizes)) {
		await writeFile(join(folder, name), "");
		await truncate(join(folder, name), size);
	}
	const machine = await caseServer().host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as string,
		context,
	);
	return { machine, folder };
}

export async function unseed(folder: string): Promise<void> {
	await rm(folder, { recursive: true, force: true });
}

/** `by` says each of `said`, in turn: words, and files by their full path; back once all are answered. */
export async function sayParts(
	session: SessionId,
	conversation: ConversationKey,
	by: Person,
	machine: string,
	said: readonly (readonly (string | { readonly path: string; readonly label: string })[])[],
) {
	const client = await caseServer().client({ kind: "person", ...by } as never, context);
	await client.root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session, conversation });
		const { view } = withTicks(feed, "read")!;
		const newest = (now: unknown) =>
			(now as ConversationView | null)?.entries.findLast(({ kind }) => kind === "pi.assistant")?.id ?? 0;
		for (const message of said) {
			const before = newest(await until(view, (now) => now !== null, ctx));
			const parts = message.map((part) =>
				typeof part === "string"
					? part
					: {
							kind: "mention" as const,
							type: "pi.files.file" as never,
							subject: { machine, path: part.path },
							label: part.label,
						},
			);
			await withTicks(feed, "send")!.submit({ parts, whenBusy: "steer", requestId: uuidv7() }, ctx);
			await until(view, (now) => newest(now) > before, within("the answer", ctx));
		}
	}, context);
}
