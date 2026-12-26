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
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, OneThing, People, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { KeyRequest, SecretsToolsKind, SWITCHES } from "./contract.ts";
import { AgentKeys, type KeyRow, OwnKeys } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { placesOf, usable } from "./reach.ts";
import { runWithKeys } from "./run.ts";
import { KeyStore, serveStore } from "./store.ts";

/** The tools' switches, a value per thing. */
const Switches = secretsPlugin.thingValue(SecretsToolsKind, "switches", switchesValue(SWITCHES));

/** How many keys a page of the owner's list holds. */
const PAGE = 200;

export default defineFacet((host, self) => {
	serveStore(host);
	serveToolSwitches(host, SecretsToolsKind, SWITCHES, Switches);
	serveRequestTypes(self, [KeyRequest]);
	// The store cleans up as it starts, so it starts with the server.
	contribute(host, secretsPlugin.id("kept"), (part) => void part.get(KeyStore, {}));

	host.serve(
		OwnKeys,
		(_params, _principal, _admitted, own) => {
			const store = own.get(KeyStore, {});
			const keys = own.list("keys", [[store.keys.all, {}]], { first: PAGE });
			return {
				keys: keys.value,
				more: (ctx) => keys.more(ctx),
				read: async (args, ctx) => ({ value: await store.read(args, ctx) }),
				add: (args, ctx) => store.add(args, ctx),
				replace: (args, ctx) => store.replace(args, ctx),
				change: (args, ctx) => store.change(args, ctx),
				remove: (args, ctx) => store.remove(args, ctx),
				standing: async ({ name, session }, ctx) => {
					const path = await placesOf(session, ctx);
					const named = (await store.rows({}, ctx)).filter((row) => row.name === name);
					const here = usable(
						named,
						path.map(({ workspace }) => workspace),
					)[0];
					// Pi itself is the path's first: a key for it is one for everywhere.
					const place = path.length > 1 ? path.at(-1)! : null;
					return {
						place: place === null ? null : { workspace: place.workspace, name: place.name },
						here: here ?? null,
						other: here === undefined ? (named[0] ?? null) : null,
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
					keys: (await mine(ctx)).map(({ name, about, elsewhere }) => ({
						name,
						about,
						ready: elsewhere || !away(machine),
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
						if (away(at.machine) && !row.elsewhere)
							throw invalid(
								"args",
								`secrets: ${name} may be used on This device only, and you work on another machine. ` +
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

/** Lets in a session's worker, for its agents, and nobody else. */
function sessionOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("secrets: a session's agents only"),
	);
}
