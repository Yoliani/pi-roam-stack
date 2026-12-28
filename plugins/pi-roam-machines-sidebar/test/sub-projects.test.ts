// What this plugin builds sub-projects on, asked of Pi itself: a project holds a project as it holds a session, takes roles
// from above, starts its sessions in its own folder, and is archived, restored and deleted with what is in it.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	mayMake,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, person, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";

it("holds a project in a project: made, used, archived, restored and deleted with it", async () => {
	const work = await realpath(await mkdtemp(join(tmpdir(), "machines-sub-")));
	const server = await testServer({}, context);
	try {
		const store = await thingsStore(server.host, context);
		const { pi } = store;
		const folder = async (name: string) => {
			await mkdir(join(work, name));
			return { folder: ids.folder(join(work, name)), model: null };
		};
		// As a page does it: a person's own call at the place.
		const ana = await person(server, { name: "Ana", in: [pi] }, context);
		const at = <T>(who: typeof ana, workspace: WorkspaceId, use: (place: never, ctx: never) => Promise<T>) =>
			server.host.root(
				async (ctx) => use((await ctx.get(Workspace, { workspace })) as never, ctx as never),
				context,
				{ principal: who },
			);
		const make = (parent: WorkspaceId, kind: string, name: string, input: object) =>
			at(ana, parent, async (place, ctx) => {
				const held = withTicks(place as never, "make" as never) as never as {
					makeWorkspace(args: object, ctx: never): Promise<{ workspace: WorkspaceId }>;
				};
				return (await held.makeWorkspace({ kind, name, input }, ctx)).workspace;
			});
		const shop = await make(pi, Project.name, "Shop", await folder("shop"));
		const app = await make(shop, Project.name, "App", await folder("app"));
		const web = await make(app, Project.name, "Web", await folder("web"));
		const chat = await make(web, SessionWorkspace.name, "Fix", { model: null, location: null });
		assert.equal((await store.workspace(web, context))?.parent, app);

		// Sessions start in the sub-project's own folder.
		const where = await server.host.root((ctx) => nearestDefaults(web, ctx), context);
		assert.equal(where.location?.kind === "folder" && where.location.location.folder, join(work, "web"));
		// A role given at the top reaches down, to make things there too.
		const berta = await person(server, { name: "Berta", in: [shop] }, context);
		const makes = await at(berta, web, async (place, ctx) =>
			until((place as { makes: never }).makes, () => true, ctx),
		);
		assert.ok(mayMake(makes as never, SessionWorkspace) && mayMake(makes as never, Project));

		const archive = (parent: WorkspaceId, workspace: WorkspaceId, archived: boolean) =>
			store.setArchived({ parent, workspace, archived }, context);
		const away = () =>
			server.host.root(async (ctx) => {
				const rows = await (await ctx.get(Things, {})).archivedOf({ workspaces: [shop, app, web, chat] }, ctx);
				return rows.map(({ archived }) => archived);
			}, context);
		await archive(app, web, true);
		assert.deepEqual(await away(), [false, false, true, true]);
		await archive(pi, shop, true);
		assert.deepEqual(await away(), [true, true, true, true]);
		// A restore brings back what its archive took: what was archived before stays so.
		await archive(pi, shop, false);
		assert.deepEqual(await away(), [false, false, true, true]);
		await archive(app, web, false);
		assert.deepEqual(await away(), [false, false, false, false]);
		await store.removeWorkspace({ parent: pi, workspace: shop } as never, context);
		// Gone at once for everyone; Pi clears what was below in the background, the deepest first.
		await assert.rejects(at(ana, shop, async () => null));
		await assert.rejects(at(ana, web, async () => null));
		const left = async () =>
			(await Promise.all([shop, app, web, chat].map((each) => store.workspace(each, context)))).filter(Boolean)
				.length;
		for (let tries = 0; tries < 50 && (await left()) > 0; tries++) await new Promise((done) => setTimeout(done, 100));
		assert.equal(await left(), 0);
	} finally {
		await server.close(context);
		await rm(work, { recursive: true, force: true });
	}
});
