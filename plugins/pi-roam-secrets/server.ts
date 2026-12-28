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
	type PluginName,
	Request,
	reportError,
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
import { messages } from "./messages.ts";
import { AgentKeys, type KeyRow, OwnItems, OwnKeys, type Parts, type Standing, type WholeKey } from "./own.ts";
import { secretsPlugin } from "./plugin.ts";
import { placesOf, usable } from "./reach.ts";
import { noteNo, openCards, serveReaders } from "./readers.ts";
import { hiddenAs, variablesOf, wrongValue } from "./rules.ts";
import { type Given, runWithKeys } from "./run.ts";
import { KeyStore, serveStore } from "./store.ts";

/** The tools' switches, a value per thing. */
const Switches = secretsPlugin.thingValue(SecretsToolsKind, "switches", switchesValue(SWITCHES));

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
			const wholeOf = async (name: string, ctx: Ctx<PiRoamPrincipal>): Promise<readonly WholeKey[]> =>
				(await store.whole({ name }, ctx)).map((row) => ({
					...row,
					readers: row.readers.map((plugin) => titleOf(plugin) ?? plugin),
				}));
			/** How a request for `name` stands in `workspace` (`""`: in no place). */
			const standing = async (
				name: string,
				workspace: WorkspaceId | "",
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Standing> => {
				const path = workspace === "" ? [] : await placesOf(workspace, ctx);
				const named = await wholeOf(name, ctx);
				const here = usable(
					named,
					path.map((each) => each.workspace),
				)[0];
				// Pi itself is the path's first: a key for it is one for everywhere.
				return {
					place: path.length > 1 ? path.at(-1)!.workspace : null,
					here: here ?? null,
					others: here === undefined ? [...named] : [],
				};
			};
			const keyOf = async (key: string, ctx: Ctx<PiRoamPrincipal>): Promise<KeyRow> => {
				const row = (await store.rows({}, ctx)).find((each) => each.key === key);
				if (row === undefined)
					throw invalid("args", `secrets: no key ${key}`, { message: messages.message("gone") });
				return row;
			};
			/** A plugin's no from before is noted before its yes, so that the yes is the last word. */
			const noted = async (plugin: string | undefined, name: string, ctx: Ctx<PiRoamPrincipal>) => {
				if (plugin !== undefined) await noteNo(store, { plugin, name }, ctx);
			};
			return {
				// All of them, so that a search on the page misses none.
				keys: own.list("keys", [[store.keys.all, {}]]).value,
				read: async (args, ctx) => ({ value: await store.read(args, ctx) }),
				look: async ({ key }, ctx) => {
					const { name } = await keyOf(key, ctx);
					const row = (await wholeOf(name, ctx)).find((each) => each.key === key);
					if (row === undefined)
						throw invalid("args", `secrets: no key ${key}`, { message: messages.message("gone") });
					return row;
				},
				add: async (args, ctx) => {
					await noted(args.plugin, args.name, ctx);
					return store.add(args, ctx);
				},
				replace: (args, ctx) => store.replace(args, ctx),
				change: (args, ctx) => store.change(args, ctx),
				extend: async (args, ctx) => {
					if (args.plugin !== undefined) await noted(args.plugin, (await keyOf(args.key, ctx)).name, ctx);
					return store.extend(args, ctx);
				},
				dropMachine: (args, ctx) => store.dropMachine(args, ctx),
				remove: (args, ctx) => store.remove(args, ctx),
				standing: ({ name, session }, ctx) => standing(name, session, ctx),
				plugins: async (args, ctx) => {
					const { rev, uses } = await store.plugins(args, ctx);
					return { rev, uses: uses.map((use) => ({ ...use, title: titleOf(use.plugin) ?? null })) };
				},
				disallow: async (args, ctx) => {
					await store.disallow(args, ctx);
					const { name } = await keyOf(args.key, ctx);
					// The plugin's open cards for the key go with the permission, as the owner's no.
					for (const request of await openCards(store, { plugin: args.plugin, name }, ctx)) {
						try {
							await (await ctx.get(Request, { request })).decline?.({}, ctx);
						} catch (error) {
							// It can only be declined by now (`asked`), so one that stays does no harm.
							reportError("secrets: a plugin's card stays open after its permission was taken back", error, ctx);
						}
					}
					return null;
				},
				asked: async (args, ctx) => {
					const found = await store.asked(args, ctx);
					if (found === null) return null;
					// The owner may have declined another of its cards for the key, from the Inbox's list for example.
					await noteNo(store, found, ctx);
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
		OwnItems,
		(_params, _principal, _admitted, own) => {
			const store = own.get(KeyStore, {});
			return {
				items: own.list("items", [[store.items.all, {}]]).value,
				read: async (args, ctx) => ({ value: await store.readPart(args, ctx) }),
				open: async (args, ctx) => {
					const { item, parts } = await store.parts(args, ctx);
					const { website, username, password, note } = parts;
					return { savedAt: item.savedAt, website, username, password: hiddenAs(password), note: note !== "" };
				},
				form: async (args, ctx) => {
					const { item, parts } = await store.parts(args, ctx);
					const { website, username, note } = parts;
					return { rev: item.rev, title: item.title, agents: item.agents, website, username, note };
				},
				add: ({ kind, title, ...parts }, ctx) => store.addItem({ kind, title, parts }, ctx),
				change: (args, ctx) => store.changeItem(args, ctx),
				share: (args, ctx) => store.share(args, ctx),
				unshare: (args, ctx) => store.unshare(args, ctx),
				allowMachine: (args, ctx) => store.allowMachine(args, ctx),
				dropMachine: (args, ctx) => store.dropItemMachine(args, ctx),
				remove: (args, ctx) => store.removeItem(args, ctx),
			};
		},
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
			/** The keys and the allowed logins of this session, told apart by `title`, which only a login has. */
			const mine = async (ctx: Ctx<PiRoamPrincipal>) => {
				const keys = (await store.rows({}, ctx)).map((row) => ({ ...row, title: undefined }));
				const logins = (await store.logins({}, ctx)).map((row) => ({ ...row, about: `Login: ${row.title}` }));
				return usable<Mine>(
					[...keys, ...logins],
					(await placesOf(session, ctx)).map(({ workspace }) => workspace),
				);
			};
			const away = (machine: string) => machine !== device.thing.value;
			return {
				look: async ({ machine }, ctx) => ({
					keys: (await mine(ctx)).map(({ name, about, title, machines: allowed }) => ({
						name,
						about,
						ready: !away(machine) || allowed.includes(machine),
						...(title === undefined ? {} : { gives: Object.values(variablesOf(name)) }),
					})),
					owner: (await people.owner({}, ctx)).person,
					away: away(machine),
				}),
				run: async ({ at, command, keys: names, timeout }, ctx) => {
					/** What the command asks for, as the owner allows it now. */
					const allowed = async (): Promise<readonly Mine[]> => {
						const caller = { kind: "agent", session } as const;
						checkMachine(at.machine, caller, await machineAnswer(things, session, at.machine, caller, ctx));
						const own = new Map((await mine(ctx)).map((row) => [row.name, row]));
						return [...new Set(names)].map((name) => {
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
					};
					await allowed();
					const reached = await reachMachine(things, machines.value, session, at.machine, ctx);
					if (reached === undefined) throw invalid("args", "secrets: this machine can't be reached");
					// Read last, and only for this command: reaching the machine may have taken long.
					const rows = await allowed();
					const given: Given[] = [];
					for (const { key, name, title } of rows)
						if (title === undefined) given.push({ name, value: await store.read({ key }, ctx), hidden: true });
						else given.push(...loginGives(name, (await store.parts({ key }, ctx)).parts));
					const twice = given.find(({ name }, at) => given.findIndex((each) => each.name === name) !== at);
					if (twice !== undefined)
						throw invalid("args", `secrets: two of these give ${twice.name}; use them in separate commands`);
					for (const { key, title } of rows)
						await (title === undefined ? store.used({ key }, ctx) : store.usedItem({ key }, ctx));
					// Opening values can take a while too, as when macOS asks for its Keychain. What was taken back until now
					// isn't given; nothing is waited for between this and the command's start.
					const now = await allowed();
					if (rows.some(({ key }, at) => now[at]!.key !== key))
						throw invalid("args", "secrets: a key was changed meanwhile; run the command again");
					return runWithKeys(reached.env, { command, folder: at.folder, given, timeout }, ctx);
				},
			};
		},
		{ admit: sessionOnly, untraced: true },
	);
});

/** What a session's agents may use: a key, or a login with its `title`. */
type Mine = Pick<KeyRow, "key" | "name" | "about" | "scope" | "machines"> & { readonly title: string | undefined };

/** What a command gets of a login, by the names of its variables; its note is never among it. */
function loginGives(login: string, { website, username, password }: Parts): readonly Given[] {
	const names = variablesOf(login);
	// Checked as it was allowed and at each change; a password that would show is never given.
	if (hiddenAs(password) !== "ok")
		throw invalid("args", `secrets: the password of ${login} can't be hidden, so it isn't given to a command`);
	return [
		{ name: names.password, value: password, hidden: true },
		// A short one, such as "admin", would hide ordinary words.
		{ name: names.username, value: username, hidden: wrongValue(username) === undefined },
		...(website === "" ? [] : [{ name: names.website, value: website, hidden: false }]),
	];
}

/** Lets in a session's worker, for its agents, and nobody else. */
function sessionOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("secrets: a session's agents only"),
	);
}
