// Accounts at work: what each service offers, and every request to a service.
import {
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type contribute,
	invalid,
	method,
	nul,
	obj,
	type SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { OneThing, RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { AccountId, type CallId } from "../activity.ts";
import { Packs } from "../contract.server.ts";
import {
	CallArgs,
	Caller,
	CallRound,
	Calls,
	Connection,
	type ConnectionsId,
	PersonalKind,
	type ServiceTool,
	sessionIn,
} from "../contract.ts";
import { mailIn } from "../mail.ts";
import { connectionsPlugin } from "../plugin.ts";
import { Rule } from "../rules.ts";
import { type BuiltInId, builtIn, SERVICES, titleOf } from "../services.ts";
import { AddedCalls, Closed, listAdded, NotGranted, type Opens, ToolChanged, wordsOf } from "./added.ts";
import { Alone } from "./alone.ts";
import { type AccountRow, Book, PERSONAL, PlaceId, secretThing } from "./book.ts";
import { callThrough } from "./calls.ts";
import { readDraft } from "./draft.ts";
import { isFresh, SignInGone } from "./google.ts";
import { Known } from "./known.ts";
import { Log } from "./log.ts";
import { callTool, GoogleError, listTools, Unauthorized } from "./mcp.ts";
import type { AddedCredential } from "./oauth.ts";
import { OpenCalls } from "./open-calls.ts";
import { renewWithApp, runsOut } from "./own-app.ts";
import { cardOf, infoOf, type Pack, packFor, under, viewOf } from "./packs.ts";
import { type Credential, PROVIDERS } from "./providers.ts";

type FacetHost = Parameters<typeof contribute>[0];

/** One place's accounts at work, or all personal ones: who may see or use which is for whoever holds this to decide. */
export const Accounts = connectionsPlugin.local("link", {
	version: 1,
	params: { place: PlaceId },
	members: {
		connections: arr(Connection),
		/** The one way to a service (`calls.ts`). */
		call: method(obj({ by: Caller, call: CallArgs }), CallRound),
		reconnect: method(obj({ account: AccountId }), nul()),
		/** The text of a pack's skill. */
		skill: method(obj({ id: str() }), str()),
		setToolRule: method(obj({ account: AccountId, tools: arr(str()), rule: Rule }), nul()),
	},
});

const packed = (pack: Pack | undefined): Pick<Connection, "pack"> => (pack ? { pack: infoOf(pack) } : {});

/** The most accounts one place, or all people together, are read with. */
const MOST = 5000;

export const encode = (credential: Credential | AddedCredential) =>
	new TextEncoder().encode(JSON.stringify(credential));
export const decode = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as Credential;

type Status = Pick<Connection, "status" | "problem" | "tools" | "sends">;
const OFF: Status = { status: "off", problem: "", tools: [] };
const AGAIN: Status = { status: "again", problem: "", tools: [] };

export function serveAccounts(host: FacetHost): void {
	host.serve(Calls, ({ connections }, self) => {
		const accounts = self.get(Accounts, { place: connections });
		return { call: (args, ctx) => accounts.call(args, ctx) };
	});
	host.serve(Accounts, ({ place }, self) => {
		const book = self.get(Book, {});
		const rows = self.liveQuery(book.accounts.ofPlace, { place }, { first: MOST });
		const personal = self.get(OneThing, { kind: PersonalKind.name }).thing;
		const thing = () => secretThing(place, personal.value);
		const secrets = self.get(Secrets, {});
		const log = self.get(Log, {});
		const packs = self.registry(Packs);
		const packOf = ({ added }: Pick<AccountRow, "added">) => (added ? packFor(packs.value, added) : undefined);
		/** A built-in service has a pack for its skills and prompts alone: what its calls may do stands in `services.ts`. */
		const aboutOf = ({ added, service }: Pick<AccountRow, "added" | "service">, all: typeof packs.value) => {
			const known = builtIn(service);
			return known ? packFor(all, SERVICES[known]) : added ? packFor(all, added) : undefined;
		};
		/** What goes out to others in a person's name goes from their own account only. */
		const here = (tools: ServiceTool[]) =>
			place === PERSONAL ? tools : tools.filter(({ group }) => group !== "send");
		const addedCalls = new AddedCalls();
		const openCalls = new OpenCalls();
		const names = new Known();
		const statuses = self.writable<{ readonly [account: AccountId]: Status }>({});
		/** The sign-in in use, read from Secrets once. A renewal waits for the one before it. */
		const open = new Map<AccountId, { readonly token: string; credential: Promise<Credential> }>();
		let live: Ctx | undefined;

		const rowOf = (account: AccountId) => rows.value.rows.find((one) => one.account === account);
		const tokenOf = (account: AccountId) => rowOf(account)?.token ?? "";
		const statusOf = (account: AccountId) => statuses.value[account];
		const set = (account: AccountId, next: Status) => statuses.set({ ...statuses.value, [account]: next });
		const titleAt = ({ added, service }: AccountRow) => titleOf(service, added?.title);

		const renew = async (token: string, old: Credential): Promise<Credential> => {
			const next = await PROVIDERS[SERVICES[old.service].provider].renew(old);
			// Google may hand out another lasting sign-in: it must not get lost with whoever asked.
			if (next.refresh !== old.refresh) {
				const value = encode(next);
				try {
					await secrets.replace({ thing: thing(), token, value }, BACKGROUND_CONTEXT);
				} finally {
					value.fill(0);
				}
			}
			return next;
		};
		/** The access token to use now. `refused` is one Google just turned down. */
		const access = async (row: AccountRow, refused?: string): Promise<string> => {
			const { account } = row;
			const token = tokenOf(account);
			if (!token) throw invalid("args", `connections: ${titleAt(row)} isn't connected`);
			let kept = open.get(account);
			if (kept?.token !== token) {
				const credential = withSecret(secrets, { thing: thing(), token }, decode, BACKGROUND_CONTEXT);
				kept = { token, credential };
				open.set(account, kept);
			}
			const before = kept.credential;
			const turn = before.then((credential) =>
				isFresh(credential) && credential.access !== refused ? credential : renew(token, credential),
			);
			kept.credential = turn;
			try {
				return (await turn).access;
			} catch (error) {
				// The next request starts from the last good one again.
				if (kept.credential === turn) kept.credential = before;
				before.catch(() => {
					if (open.get(account) === kept) open.delete(account);
				});
				throw error;
			}
		};
		const signedIn = async <T>(row: AccountRow, work: (token: string) => Promise<T>): Promise<T> => {
			const { account } = row;
			const used = tokenOf(account);
			try {
				const token = await access(row);
				try {
					return await work(token);
				} catch (error) {
					if (!(error instanceof Unauthorized)) throw error;
				}
				try {
					return await work(await access(row, token));
				} catch (error) {
					throw error instanceof Unauthorized ? new SignInGone() : error;
				}
			} catch (error) {
				if (!(error instanceof SignInGone)) throw error;
				if (tokenOf(account) === used) set(account, AGAIN);
				throw invalid("args", `connections: ${titleAt(row)} needs a person to sign in again`);
			}
		};
		/** Whether the person let Pi send there: the sign-in in use says so. */
		const maySend = async ({ account }: AccountRow, service: BuiltInId): Promise<boolean> => {
			const { sendScope } = SERVICES[service];
			const scopes = (await open.get(account)?.credential)?.scopes ?? [];
			return sendScope !== undefined && scopes.includes(sendScope);
		};
		const connect = async (row: AccountRow, service: BuiltInId, context: Context) => {
			const { account } = row;
			const token = tokenOf(account);
			if (!token) return set(account, OFF);
			set(account, { status: "connecting", problem: "", tools: [] });
			try {
				const [tools, address] = await signedIn(row, (bearer) =>
					Promise.all([
						listTools(service, bearer, context.abortSignal),
						row.name || PROVIDERS[SERVICES[service].provider].account(service, bearer, context.abortSignal),
					]),
				);
				if (context.abortSignal?.aborted || tokenOf(account) !== token) return;
				const sends = await maySend(row, service);
				// An account from an earlier version: its address wasn't kept.
				if (!row.name && address) await book.setName({ account, name: address }, context);
				if (tokenOf(account) === token) set(account, { status: "connected", problem: "", tools, sends });
			} catch (error) {
				if (context.abortSignal?.aborted || tokenOf(account) !== token) return;
				if (statusOf(account)?.status === "again") return;
				// Only the service's own words: other failures may name what they carried.
				const problem = error instanceof GoogleError ? error.message : "";
				set(account, { status: "failed", problem, tools: [] });
			}
		};

		/** What opens each added service, read from Secrets once. */
		const opened = new Map<AccountId, { readonly wanted: string; readonly opens: Promise<Opens> }>();
		/** What an account is reached with now, `""` while it can't be. */
		const wantedOf = (account: AccountId): string => {
			const row = rowOf(account);
			if (!row?.claimed) return "";
			if (!row.added) return row.token;
			const { header, signIn } = row.added;
			return signIn === "none" || row.token ? JSON.stringify([signIn, header, row.token]) : "";
		};
		const read = async ({ added, service, token }: AccountRow): Promise<Opens> => {
			const kept = await withSecret(
				secrets,
				{ thing: thing(), token },
				(bytes) => JSON.parse(new TextDecoder().decode(bytes)) as AddedCredential,
				BACKGROUND_CONTEXT,
			);
			if ("key" in kept) return { key: kept.key };
			let turn: Promise<unknown> = Promise.resolve();
			if ("tokens" in kept) {
				const { app, sends = false } = kept;
				let { tokens } = kept;
				return {
					sends,
					bearer: () => {
						const mine = turn.then(async () => {
							if (!runsOut(tokens)) return tokens.access;
							const next = await renewWithApp(packOf({ added })?.app?.token ?? "", app, tokens);
							const value = encode({ service, app, sends, tokens: next });
							try {
								await secrets.replace({ thing: thing(), token, value }, BACKGROUND_CONTEXT);
							} finally {
								value.fill(0);
							}
							tokens = next;
							return next.access;
						});
						turn = mine.catch(() => undefined);
						return mine;
					},
				};
			}
			const { app, sends = false } = kept;
			let { state } = kept;
			return {
				app,
				sends,
				store: {
					load: () => structuredClone(state),
					save: async (next) => {
						const value = encode({ service, state: next, ...(app ? { app, sends } : {}) });
						try {
							await secrets.replace({ thing: thing(), token, value }, BACKGROUND_CONTEXT);
						} finally {
							value.fill(0);
						}
						state = structuredClone(next);
					},
					// One renewal at a time.
					withRefreshLock: (work) => {
						const mine = turn.then(work);
						turn = mine.catch(() => undefined);
						return mine;
					},
				},
			};
		};
		const opensOf = (row: AccountRow, wanted: string): Promise<Opens> => {
			const { account } = row;
			const kept = opened.get(account);
			if (kept?.wanted === wanted) return kept.opens;
			const opens = row.added?.signIn === "none" ? Promise.resolve(undefined) : read(row);
			opened.set(account, { wanted, opens });
			opens.catch(() => {
				if (opened.get(account)?.opens === opens) opened.delete(account);
			});
			return opens;
		};
		const connectingNow = new Map<AccountId, Promise<void>>();
		const connectAdded = (account: AccountId, context: Context): Promise<void> => {
			const mine = reach(account, context).finally(() => {
				if (connectingNow.get(account) === mine) connectingNow.delete(account);
			});
			connectingNow.set(account, mine);
			return mine;
		};
		/** An added service's tools as it lists them, also for a caller who comes before anyone looked at it. */
		const toolsOf = async (row: AccountRow, context: Context): Promise<readonly ServiceTool[]> => {
			const { account } = row;
			if (!row.added) return [];
			if (statusOf(account)?.status !== "connected")
				await (connectingNow.get(account) ?? connectAdded(account, context));
			const now = statusOf(account);
			if (now?.status === "connected") return now.tools;
			throw invalid(
				"args",
				now?.status === "failed"
					? `connections: ${titleAt(row)} can't be reached right now`
					: `connections: ${titleAt(row)} needs a person to sign in again`,
			);
		};
		const reach = async (account: AccountId, context: Context): Promise<void> => {
			const row = rowOf(account);
			const wanted = wantedOf(account);
			if (!row?.added || !wanted) return set(account, OFF);
			set(account, { status: "connecting", problem: "", tools: [] });
			const current = () => !context.abortSignal?.aborted && wantedOf(account) === wanted;
			try {
				const opens = await opensOf(row, wanted);
				const pack = packOf(row);
				const tools = here(under(pack, await listAdded(row.added, opens, pack?.rest, context.abortSignal)));
				const sends = pack?.app?.sendScopes && opens && "sends" in opens ? { sends: opens.sends === true } : {};
				if (current()) set(account, { status: "connected", problem: "", tools, ...sends });
			} catch (error) {
				if (!current()) return;
				if (error instanceof Closed) return set(account, AGAIN);
				set(account, { status: "failed", problem: wordsOf(error), tools: [] });
			}
		};
		const sendAdded = async (
			account: AccountId,
			{
				line,
				mark,
				...call
			}: Pick<CallArgs, "tool" | "arguments" | "answers"> & {
				readonly line: CallId;
				readonly mark: string;
			},
			signal?: AbortSignal,
		) => {
			const row = rowOf(account);
			const one = row?.added;
			const wanted = wantedOf(account);
			if (!row || !one || !wanted) throw invalid("args", "connections: this service isn't connected");
			const listed = (found: ServiceTool[]) => {
				const tools = here(under(packOf(row), found));
				// A pack's own action asks no server for its list.
				if (one.pack === undefined && packOf(row)?.rest?.actions[call.tool]) return tools;
				const now = statusOf(account);
				const marks = (all: readonly ServiceTool[]) => all.map((tool) => tool.mark).join();
				if (wantedOf(account) === wanted && now?.status === "connected" && marks(now.tools) !== marks(tools))
					set(account, { ...now, tools });
				return tools;
			};
			try {
				return await addedCalls.send(
					line,
					one,
					await opensOf(row, wanted),
					call,
					{ mark, listed, rest: packOf(row)?.rest },
					signal,
				);
			} catch (error) {
				if (error instanceof ToolChanged)
					throw invalid("args", "connections: the service changed this tool, so nothing was done. Call it again.");
				// The sign-in still counts for the rest: the account stays as it is.
				if (error instanceof NotGranted)
					throw invalid(
						"args",
						`connections: ${one.title} refused this. The sign-in there lacks a permission${error.message && `: ${error.message}`}. Tell the person which and what for. Only they can add it: under Connections, with a new sign-in, where they choose it on ${one.title}'s page.`,
					);
				if (error instanceof Closed) {
					if (wantedOf(account) === wanted) set(account, AGAIN);
					throw invalid("args", `connections: ${one.title} needs a person to sign in again`);
				}
				// Only the service's own words: other failures may name what they carried.
				const words = wordsOf(error);
				throw invalid("args", words ? `${one.title}: ${words}` : `connections: ${one.title} gave no usable answer`);
			}
		};

		const start = (row: AccountRow, context: Context) => {
			const known = builtIn(row.service);
			return known ? connect(row, known, context) : connectAdded(row.account, context);
		};
		let known = new Map<AccountId, string>();
		const follow = () => {
			if (!live) return;
			const before = known;
			known = new Map(rows.value.rows.map(({ account }) => [account, wantedOf(account)]));
			const gone = [...before.keys()].filter((account) => !known.has(account));
			if (gone.length > 0)
				statuses.set(
					Object.fromEntries(Object.entries(statuses.value).filter(([one]) => known.has(one as AccountId))),
				);
			for (const account of [...gone, ...known.keys()]) {
				if ((before.get(account) ?? "") === (known.get(account) ?? "")) continue;
				open.delete(account);
				opened.delete(account);
				const row = rowOf(account);
				if (row?.claimed) void start(row, live);
			}
		};
		self.on(rows, follow);
		self.onLive(async (context) => {
			live = context;
			follow();
			if (place === PERSONAL)
				for (const { line, owner, session } of await log.waiting({}, context))
					if (owner !== "") openCalls.watch(line, session as SessionId, owner, context);
			await new Promise<void>((resolve) => {
				if (context.abortSignal?.aborted) resolve();
				else context.abortSignal?.addEventListener("abort", () => resolve(), { once: true });
			});
			live = undefined;
			addedCalls.stop();
		});

		/** The account a call is for. A place's default stands in where another plugin names none. */
		const accountFor = ({ account, service }: CallArgs) =>
			rows.value.rows.find(
				(row) =>
					row.claimed &&
					row.service === service &&
					(account === undefined ? place !== PERSONAL && row.standard : row.account === account),
			);
		return {
			connections: self.derive([rows, statuses, packs], ([{ rows }, now, packs]) =>
				rows.map(({ added, claimed, place: _place, since: _since, token: _token, ...row }) => ({
					...row,
					...packed(aboutOf({ added, service: row.service }, packs)),
					...(claimed ? (now[row.account] ?? OFF) : { ...OFF, status: "unclaimed" as const }),
					...(added ? { added } : {}),
				})),
			),
			call: async ({ by, call }, ctx) => {
				const row = accountFor(call);
				if (!row) {
					// Whoever asks for an account that isn't theirs learns no more than that.
					if (place === PERSONAL) return { kind: "refused", why: "others" };
					throw invalid("args", "connections: this account isn't connected here");
				}
				const { account, owner, service } = row;
				const round = await callThrough(
					{
						connections: thing() as ConnectionsId,
						account,
						owner,
						name: row.name,
						may: async (context) => {
							const now = rowOf(account);
							if (!now?.claimed || now.owner !== owner) return false;
							if (owner === "") return true;
							if (by.who !== "agent" || !by.session || !call.authors) return false;
							const sessions = [by.session as SessionId];
							for (const author of call.authors) {
								const other = sessionIn(author);
								if (other) sessions.push(other);
								else if (author !== owner) return false;
							}
							for (const session of sessions)
								if ((await (await ctx.get(Alone, { session })).now({}, ctx)) !== owner) return false;
							context.abortSignal?.throwIfAborted();
							return true;
						},
						rules: () => ({ [service]: rowOf(account)?.rules ?? {} }),
						toolRules: () => ({ [service]: rowOf(account)?.toolRules ?? {} }),
						tool: async (_service, name, context) =>
							(await toolsOf(row, context)).find((tool) => tool.name === name),
						log,
						settled: async (request) => (await ctx.get(RequestOutcomeOf, { request })).outcome.value,
						send: (out, signal) => {
							const { answers, arguments: args, tool } = out;
							const known = builtIn(out.service);
							return known
								? signedIn(row, (token) => callTool(known, token, tool, args, answers, signal))
								: sendAdded(account, out, signal);
						},
						mail: async ({ arguments: args }, read, context) => {
							const known = builtIn(service);
							if (!known) throw invalid("args", "connections: this service sends no mail");
							const provider = PROVIDERS[SERVICES[known].provider];
							const address = await signedIn(row, (token) =>
								provider.account(known, token, context.abortSignal),
							);
							const { title } = SERVICES[known];
							if (!(await maySend(row, known)))
								throw invalid(
									"args",
									`connections: a person has to allow sending at ${title} first, in Connections. Nothing was sent`,
								);
							const from = address || row.name;
							if (!from)
								throw invalid(
									"args",
									`connections: ${title} doesn't say whose account this is. Nothing was sent`,
								);
							const mail = mailIn(args, from);
							return "draftId" in mail ? readDraft(mail.draftId, from, read) : mail;
						},
						card: ({ arguments: args, tool: name }) => {
							const tool = statusOf(account)?.tools.find((one) => one.name === name);
							return row.added && tool ? cardOf(row.added, packOf(row), tool, args) : undefined;
						},
						about: ({ arguments: args }) => (builtIn(service) ? names.of(by.session, args) : undefined),
						drop: (line) => addedCalls.drop(line),
					},
					by,
					account === call.account ? call : { ...call, account, byDefault: true },
					ctx,
				);
				if (round.kind === "ask" || round.kind === "input") {
					if (owner !== "" && live) openCalls.watch(round.line, by.session as SessionId, owner, live);
				} else if (call.line) openCalls.over(call.line);
				if (round.kind === "complete" && !row.added)
					names.learn(by.session, call.tool, call.arguments, round.result);
				const view =
					round.kind === "complete" && row.added
						? viewOf(row.added, packOf(row), call.tool, round.result)
						: undefined;
				return view ? { ...round, view } : round;
			},
			skill: async ({ id }) => {
				for (const row of rows.value.rows)
					for (const skill of aboutOf(row, packs.value)?.skills ?? []) if (skill.id === id) return skill.text;
				throw invalid("args", "connections: no such skill here");
			},
			setToolRule: async ({ account, rule, tools }, ctx) => {
				const row = rowOf(account);
				const listed = row ? await toolsOf(row, ctx) : [];
				const chosen = listed.filter(({ name }) => tools.includes(name));
				if (chosen.length < new Set(tools).size) throw invalid("args", "connections: no such tool");
				if (rule !== "never" && chosen.some(({ group }) => group === "delete"))
					throw invalid("args", "connections: agents never delete");
				if (rule === "allow" && !chosen.every(({ reads }) => reads))
					throw invalid("args", "connections: only a tool that just reads can always be allowed");
				const toolRules = Object.fromEntries(chosen.map(({ mark, name }) => [name, { rule, mark }]));
				await book.setRules({ account, toolRules }, ctx);
				return null;
			},
			reconnect: async ({ account }) => {
				const row = rowOf(account);
				if (live && row?.claimed) void start(row, live);
				return null;
			},
		};
	});
}
