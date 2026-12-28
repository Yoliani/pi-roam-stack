// What the Python reads from a real Pi's store: written by a throwaway Pi of this version, read where a Pi's data is.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, testServer } from "@earendil-works/pi-roam/v1/testing";
import { readRemotePi } from "../remote-server.ts";

/** A machine whose home is `home`, running commands as they are. */
const machine = (home: string) =>
	({
		env: {
			exec: ([command, ...args]: string[], { onOutput }: { onOutput: (...told: unknown[]) => void }) =>
				new Promise((done) => {
					const child = spawn(command!, args, { env: { PATH: process.env.PATH, HOME: home } });
					for (const stream of ["stdout", "stderr"] as const)
						child[stream].on("data", (text) => onOutput(String(text), context, { stream }));
					child.on("close", (exitCode) => done({ ok: true, value: { exitCode } }));
				}),
		},
	}) as unknown as MachineHost;

it("reads the sessions, projects, folders and remotes of a Pi, and nothing secret", async () => {
	const home = await realpath(await mkdtemp(join(tmpdir(), "machines-store-")));
	const server = await testServer({}, context);
	try {
		const folder = join(home, "shop");
		await mkdir(join(folder, ".git"), { recursive: true });
		await writeFile(join(folder, ".git/config"), '[remote "origin"]\n\turl = https://ana:secret@h.io/ana/shop.git\n');
		const cartFolder = join(folder, "cart");
		await mkdir(cartFolder);
		const by = { kind: "plugin", plugin: ids.plugin("pi.testing") } as const;
		const made = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const root = await things.pi({}, ctx);
			const make = async (kind: typeof Project, workspace: WorkspaceId, name: string, input: object) =>
				(await makeWorkspace(things, kind, { workspace, name, input, by } as never, ctx)).workspace;
			const shop = await make(Project, root, "Shop", { folder });
			const cart = await make(Project, shop, "Cart", { folder: cartFolder });
			const session = SessionWorkspace as never as typeof Project;
			const inside = await make(session, shop, "Fix cart", { model: null });
			const chat = await make(session, root, "Hello", { model: null });
			const gone = await make(session, root, "Gone", { model: null });
			return { root, shop, cart, inside, chat, gone };
		}, context);
		await server.host.root(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: made.root }), "move")!;
			// A session just made is still being set up for a moment.
			for (let tries = 0; ; tries++) {
				try {
					return void (await place.archiveWorkspace({ workspace: made.gone, archived: true }, ctx));
				} catch (error) {
					if (tries === 50) throw error;
					await new Promise((done) => setTimeout(done, 100));
				}
			}
		}, context);
		await mkdir(join(home, ".local/share/pi/pis"), { recursive: true });
		await symlink(server.dataDir, join(home, ".local/share/pi/pis/default"));
		const answer = await readRemotePi(machine(home), context);
		assert.equal(answer.why, undefined);
		assert.equal(answer.root, made.root);
		assert.deepEqual(answer.projects, [
			{ id: made.cart, name: "Cart", parent: made.shop, folder: cartFolder },
			{ id: made.shop, name: "Shop", folder, repo: "h.io/ana/shop" },
		]);
		assert.deepEqual(
			answer.sessions.map(({ id, parent }) => [id, parent]).toSorted(),
			[
				[made.inside, made.shop],
				[made.chat, undefined],
			].toSorted(),
		);
		assert.deepEqual(
			answer.archived?.map(({ id, name, parent }) => [id, name, parent]),
			[[made.gone, "Gone", undefined]],
		);
		assert.ok(!JSON.stringify(answer).includes("secret"));
	} finally {
		await server.close(context);
		await rm(home, { recursive: true, force: true });
	}
});
