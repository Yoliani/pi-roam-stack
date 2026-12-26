// roam-test: keeps no state
// The secrets on the server: the store, the owner's object, the agents' one, and the switches of the agents' tools.

import {
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	invalid,
	type PathRow,
	type PiRoamPrincipal,
	type PluginName,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	admitOwner,
	OneThing,
	People,
	ServerRuntime,
	serveRequestTypes,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { KeyRequest, PluginKeyRequest, SecretsToolsKind, SWITCHES } from "./contract.ts";
import { AgentKeys, type KeyRow, OwnKeys, type Standing } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { placesOf, usable } from "./reach.ts";
import { serveReaders } from "./readers.ts";
import { runWithKeys } from "./run.ts";
import { KeyStore, serveStore } from "./store.ts";

/** The tools' switches, a value per thing. */
const Switches = secretsPlugin.thingValue(SecretsToolsKind, "switches", switchesValue(SWITCHES));

/** How many keys a page of the owner's list holds. */
const PAGE = 200;

export default defineFacet((host, self) => {
	serveStore(host);
	serveToolSwitches(host, SecretsToolsKind, SWITCHES, Switches);
	serveRequestTypes(self, [KeyRequest, PluginKeyRequest]);
	serveReaders(host);
	// The store cleans up as it starts, so it starts with the server.
	contribute(host, secretsPlugin.id("kept"), (part) => void part.get(KeyStore, {}));

	host.serve(
		OwnKeys,
		(_params, _principal, _admitted, own) => {
			const store = own.get(KeyStore, {});
			const runtime = own.registry(ServerRuntime);
			const titleOf = (plugin: string) => runtime.value.plugins.rows().byName(plugin as PluginName)?.manifest?.title;
			/** How a request for `name` stands in `workspace` (`""`: in no place). */
			const standing = async (
				name: string,
				workspace: WorkspaceId | "",
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Standing> => {
				const path = workspace === "" ? [] : await placesOf(workspace, ctx);
				const named = (await store.rows({}, ctx)).filter((row) => row.name === name);
				const here = usable(
					named,
					path.map((each) => each.workspace),
				)[0];
				// Pi itself is the path's first: a key for it is one for everywhere.
				const place = path.length > 1 ? path.at(-1)! : null;
				const others = [];
				for (const row of here === undefined ? named : []) {
					const places = [];
					for (const each of row.scope.kind === "places" ? row.scope.places : [])
						places.push(pathWords(await placesOf(each, ctx)));
					others.push({ row, places: places.filter((words) => words !== "") });
				}
				return {
					place: place === null ? null : { workspace: place.workspace, name: pathWords(path) },
					here: here ?? null,
					others,
				};
			};
			const keys = own.list("keys", [[store.keys.all, {}]], { first: PAGE });
			return {
				keys: keys.value,
				more: (ctx) => keys.more(ctx),
				read: async (args, ctx) => ({ value: await store.read(args, ctx) }),
				add: (args, ctx) => store.add(args, ctx),
				replace: (args, ctx) => store.replace(args, ctx),
				change: (args, ctx) => store.change(args, ctx),
				extend: (args, ctx) => store.extend(args, ctx),
				dropMachine: (args, ctx) => store.dropMachine(args, ctx),
				remove: (args, ctx) => store.remove(args, ctx),
				standing: ({ name, session }, ctx) => standing(name, session, ctx),
				plugins: async (args, ctx) =>
					(await store.plugins(args, ctx)).map((use) => ({ ...use, title: titleOf(use.plugin) ?? null })),
				allow: (args, ctx) => store.allow(args, ctx),
				disallow: (args, ctx) => store.disallow(args, ctx),
				asked: async (args, ctx) => {
					const wish = await store.asked(args, ctx);
					if (wish === null) return null;
					const { plugin, name, workspace } = wish;
					return {
						plugin,
						title: titleOf(plugin) ?? plugin,
						name,
						standing: await standing(name, workspace, ctx),
					};
				},
			};
		},
		// Values are among its arguments and answers: no trace of its calls.
		{ admit: admitOwner, untraced: true },
	);

	host.serve(
		AgentKeys,
		(_params, principal, _admitted, own) => {
			const store = own.get(KeyStore, {});
			const things = own.get(Things, {});
			const people = own.get(People, {});
			const device = own.get(OneThing, { kind: ThisDevice.name });
			const machines = own.registry(MachineConnections);
			// `sessionOnly` lets in nobody else.
			const session = (principal as { readonly session: SessionId }).session;
			const mine = async (ctx: Ctx<PiRoamPrincipal>) =>
				usable(
					await store.rows({}, ctx),
					(await placesOf(session, ctx)).map(({ workspace }) => workspace),
				);
			const away = (machine: string) => machine !== device.thing.value;
			return {
				look: async ({ machine }, ctx) => ({
					keys: (await mine(ctx)).map(({ name, about, machines: allowed }) => ({
						name,
						about,
						ready: !away(machine) || allowed.includes(machine),
					})),
					owner: (await people.owner({}, ctx)).person,
					away: away(machine),
				}),
				run: async ({ at, command, keys: names, timeout }, ctx) => {
					const caller = { kind: "agent", session } as const;
					checkMachine(at.machine, caller, await machineAnswer(things, session, at.machine, caller, ctx));
					const own = new Map((await mine(ctx)).map((row) => [row.name, row]));
					const rows = [...new Set(names)].map((name): KeyRow => {
						const row = own.get(name);
						if (row === undefined) throw invalid("args", `secrets: there is no key ${name} for this session`);
						if (away(at.machine) && !row.machines.includes(at.machine))
							throw invalid(
								"args",
								`secrets: ${name} may not be used on the machine you work on. ` +
									"Ask the owner to allow it with the request tool.",
							);
						return row;
					});
					const reached = await reachMachine(things, machines.value, session, at.machine, ctx);
					if (reached === undefined) throw invalid("args", "secrets: this machine can't be reached");
					// Read last, and only for this command.
					const keys = [];
					for (const { key, name } of rows) keys.push({ name, value: await store.read({ key }, ctx) });
					for (const { key } of rows) await store.used({ key }, ctx);
					return runWithKeys(reached.env, { command, folder: at.folder, keys, timeout }, ctx);
				},
			};
		},
		{ admit: sessionOnly, untraced: true },
	);
});

/** A place by its whole path without Pi, as two may have one name; empty for one that is gone. */
const pathWords = (path: readonly PathRow[]): string =>
	path
		.slice(1)
		.map(({ name }) => name)
		.join(" › ");

/** Lets in a session's worker, for its agents, and nobody else. */
function sessionOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("secrets: a session's agents only"),
	);
}
