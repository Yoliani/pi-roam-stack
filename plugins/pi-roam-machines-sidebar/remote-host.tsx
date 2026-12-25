// The app's own components over another Pi: inside `RemoteHost` everything they hold (sessions, projects, models, files,
// requests) is that Pi's, through the relay, while the page around them, its code and its plugins stay this one's.
//
// Components find what they hold through the page's host, given by a React context Pi's API doesn't export. It is read
// from the tree this component stands in (`hostContext`); a Pi where that finds none says it can't show it.

import {
	BACKGROUND_CONTEXT,
	createHost,
	type Host,
	hostLanguage,
	LINK_PROTOCOL,
	PAGE_SIGN_IN_STORAGE,
	type PiRoamPrincipal,
	TOKEN_PROTOCOL,
	webSocketLink,
} from "@earendil-works/pi-roam/v1";
import { CommandScope, ErrorLine, useHeld, useHost, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { CommandMenuOpener, type OpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { PageHolds } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type Context,
	createContext,
	type ReactNode,
	useCallback,
	useEffect,
	useState,
	useSyncExternalStore,
} from "react";
import { messages } from "./messages.ts";
import styles from "./remote-panel.module.css";
import { RemoteWire, THERE_PATH, WIRE_PATH } from "./remote-wire.ts";

type PageHost = Host<PiRoamPrincipal>;
type Way = { readonly ticket: string; readonly there: string };

/** Whether components stand in another Pi, and the folder its start screen starts in. */
export const Elsewhere = createContext<{ readonly startIn?: string | undefined } | undefined>(undefined);

export function RemoteHost({
	server,
	startIn,
	children,
}: {
	readonly server: string;
	readonly startIn?: string | undefined;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const page = useHost() as PageHost;
	const wire = useHeld(RemoteWire, { server }, []);
	const plain = wire.kind === "ready" ? wire.held.plain : undefined;
	const [HostContext, setContext] = useState<Context<PageHost>>();
	const [connection, setConnection] = useState<Connection>();
	const [missing, setMissing] = useState(false);
	const find = useCallback(
		(element: Element | null) => {
			if (element === null) return;
			const found = hostContext(element, page);
			if (found === undefined) setMissing(true);
			else setContext(() => found);
		},
		[page],
	);
	useEffect(() => {
		if (plain === undefined || HostContext === undefined) return;
		const taken = connectionTo(page, server, HostContext);
		taken.take(() => plain.open({}, BACKGROUND_CONTEXT));
		setConnection(taken);
		return () => taken.leave();
	}, [page, server, plain, HostContext]);
	const state = useSyncExternalStore(connection?.subscribe ?? never, () => connection?.state ?? CONNECTING);
	const why = missing
		? t("noHost")
		: wire.kind === "failed"
			? wire.error
			: wire.kind === "unavailable"
				? (wire.why ?? t("notFound"))
				: state.why;
	return (
		<>
			<span hidden ref={find} />
			<ErrorLine text={why} />
			{HostContext !== undefined && connection !== undefined && state.met ? (
				<HostContext value={connection.host}>
					<Elsewhere value={{ startIn }}>{children}</Elsewhere>
				</HostContext>
			) : why === undefined ? (
				<p className={styles.note}>{t("connecting")}</p>
			) : null}
		</>
	);
}

const never = () => () => undefined;

/** How a connection stands: whether the other Pi ever answered (what it showed stays while it reconnects), why not. */
type State = { readonly met: boolean; readonly why?: string | undefined };
const CONNECTING: State = { met: false };

const RETRY_FIRST_MS = 500;
const RETRY_MAX_MS = 15_000;
/** How long a connection no panel uses stays: a new session's first message and its files are still on their way. */
const LINGER_MS = 5 * 60_000;

/** The page's connections, one per Pi: its start screen and its sessions share it. */
const connections = new WeakMap<PageHost, Map<string, Connection>>();
let live: readonly Connection[] = [];
const watchers = new Set<() => void>();

function setLive(next: readonly Connection[]): void {
	live = next;
	for (const watcher of watchers) watcher();
}

function watchLive(watcher: () => void): () => void {
	watchers.add(watcher);
	return () => watchers.delete(watcher);
}

/**
 * What the app keeps running beside every page, for each other Pi too: the transcript's, which sends a new session's
 * first message and its files, whatever shows meanwhile. The other plugins' are the page's one (its command menu).
 */
export function RemoteHolds() {
	const holds = useRegistry(PageHolds);
	const now = useSyncExternalStore(watchLive, () => live);
	const kept = holds?.filter(({ plugin }) => plugin === "transcript") ?? [];
	return now.map(({ id, host, context: HostContext }) => (
		<HostContext key={id} value={host}>
			{/* A scope of their own: the page's commands stay the page's. */}
			<CommandScope>
				{kept.map(({ key, component: Hold }) => (
					<Hold key={key} />
				))}
			</CommandScope>
		</HostContext>
	));
}

function connectionTo(page: PageHost, server: string, context: Context<PageHost>): Connection {
	const known = connections.get(page) ?? new Map<string, Connection>();
	connections.set(page, known);
	const found = known.get(server) ?? new Connection(page, context, () => known.delete(server));
	known.set(server, found);
	return found;
}

/** A host over another Pi, connected again after each loss while a panel uses it. */
class Connection {
	readonly host: PageHost;
	readonly id = crypto.randomUUID();
	readonly context: Context<PageHost>;
	state: State = CONNECTING;
	readonly #ended: () => void;
	readonly #mute: () => void;
	readonly #listeners = new Set<() => void>();
	#open: (() => Promise<Way>) | undefined;
	#there = "";
	#users = 0;
	#socket: WebSocket | undefined;
	#retry: ReturnType<typeof setTimeout> | undefined;
	#linger: ReturnType<typeof setTimeout> | undefined;
	#wait = RETRY_FIRST_MS;
	#stopped = false;

	constructor(page: PageHost, context: Context<PageHost>, ended: () => void) {
		this.#ended = ended;
		this.context = context;
		this.host = createHost<PiRoamPrincipal>({ onError: (error) => console.warn("edgardo.machines:", error) });
		this.#borrow(page, context);
		const language = hostLanguage(page);
		const speak = () => hostLanguage(this.host).set(language.read());
		speak();
		this.#mute = language.subscribe(speak);
		void this.host.load([], BACKGROUND_CONTEXT);
	}

	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** A panel uses it, `open` asking this Pi for the way there. */
	take(open: () => Promise<Way>): void {
		this.#users += 1;
		this.#open = open;
		clearTimeout(this.#linger);
		if (!live.includes(this)) setLive([...live, this]);
		if (this.#socket === undefined && this.#retry === undefined) void this.#connect();
	}

	leave(): void {
		this.#users -= 1;
		if (this.#users === 0) this.#linger = setTimeout(() => this.#stop(), LINGER_MS);
	}

	/** The page's plugins, their components and parts, are this page's own; what is held is the other Pi's. */
	#borrow(page: PageHost, HostContext: Context<PageHost>): void {
		const { host } = this;
		// A page the menu opens is drawn outside the panel: it goes there with the other Pi around it.
		const opener = (open: OpenCommandMenu | undefined): OpenCommandMenu | undefined =>
			open &&
			((shown) =>
				open({
					...shown,
					page: (
						<HostContext value={host}>
							<Elsewhere value={{}}>{shown.page}</Elsewhere>
						</HostContext>
					),
				}));
		const usable = ((R: Parameters<PageHost["usableRegistry"]>[0]) => {
			const value = page.usableRegistry(R);
			return (R as { name: string }).name === CommandMenuOpener.name && value !== undefined
				? mapped(value as object, (now) => opener(now as OpenCommandMenu | undefined))
				: value;
		}) as PageHost["usableRegistry"];
		const hold = host.hold.bind(host) as (...args: unknown[]) => object;
		Object.defineProperties(host, {
			registry: { value: page.registry.bind(page) },
			usableRegistry: { value: usable },
			hold: { value: (...args: unknown[]) => this.#addressed(hold(...args)) },
		});
	}

	/** `held`, the addresses its methods answer (a file's, a terminal's) leading there through the relay. */
	#addressed(held: object): object {
		const methods = new WeakMap<object, unknown>();
		return new Proxy(held, {
			get: (target, name) => {
				const member = Reflect.get(target, name, target) as unknown;
				if (typeof member !== "function" || typeof name !== "string" || name === "release" || name === "retry")
					return member;
				const known = methods.get(member);
				if (known !== undefined) return known;
				const method = (...args: unknown[]) => {
					const answer = member(...args) as unknown;
					return answer instanceof Promise ? answer.then((value) => this.#leading(value)) : answer;
				};
				methods.set(member, method);
				return method;
			},
		});
	}

	#leading(value: unknown): unknown {
		if (typeof value !== "object" || value === null || !("url" in value)) return value;
		const { url } = value;
		return typeof url === "string" && url.startsWith("/x/")
			? { ...value, url: `${THERE_PATH}/${this.#there}${url}` }
			: value;
	}

	#tell(state: State): void {
		this.state = state;
		for (const listener of this.#listeners) listener();
	}

	async #connect(): Promise<void> {
		this.#retry = undefined;
		try {
			const way = await this.#open?.();
			if (way === undefined || this.#stopped) return;
			this.#there = way.there;
			const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE) ?? "";
			const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}${WIRE_PATH}/${way.ticket}`, [
				LINK_PROTOCOL,
				`${TOKEN_PROTOCOL}${token}`,
			]);
			this.#socket = socket;
			socket.addEventListener(
				"message",
				() => {
					this.#wait = RETRY_FIRST_MS;
					this.#tell({ met: true });
				},
				{ once: true },
			);
			socket.addEventListener("close", () => this.#lost(), { once: true });
			this.host.connect(webSocketLink(socket), { principal: { kind: "server" } }, BACKGROUND_CONTEXT);
		} catch (error) {
			this.#tell({ ...this.state, why: error instanceof Error ? error.message : String(error) });
			this.#lost();
		}
	}

	#lost(): void {
		this.#socket = undefined;
		if (this.#stopped) return;
		this.#retry = setTimeout(() => void this.#connect(), this.#wait);
		this.#wait = Math.min(this.#wait * 2, RETRY_MAX_MS);
	}

	#stop(): void {
		this.#stopped = true;
		this.#ended();
		setLive(live.filter((each) => each !== this));
		this.#mute();
		clearTimeout(this.#retry);
		this.#socket?.close();
		void this.host.close(BACKGROUND_CONTEXT).catch(() => undefined);
	}
}

const mappings = new WeakMap<object, object>();

/** The followed `source`, its value read through `map`; one per source, and one value per value of it. */
function mapped(source: object, map: (value: unknown) => unknown): object {
	const known = mappings.get(source);
	if (known !== undefined) return known;
	let last: { readonly from: unknown; readonly to: unknown } | undefined;
	const made = new Proxy(source, {
		get: (target, name) => {
			const member = Reflect.get(target, name, target) as unknown;
			if (name !== "value") return typeof member === "function" ? member.bind(target) : member;
			if (last === undefined || last.from !== member) last = { from: member, to: map(member) };
			return last.to;
		},
	});
	mappings.set(source, made);
	return made;
}

/** What of React's own tree is read: each part's parent, its type (a context, for a provider) and its props. */
type Part = {
	readonly return: Part | null;
	readonly type: unknown;
	readonly memoizedProps: { readonly value?: unknown } | null;
};

/** The context whose nearest provider above `element` gives `host`. */
function hostContext(element: Element, host: PageHost): Context<PageHost> | undefined {
	const key = Object.keys(element).find((each) => each.startsWith("__reactFiber$"));
	if (key === undefined) return undefined;
	let part: Part | null = (element as unknown as Record<string, Part>)[key] ?? null;
	while (part !== null) {
		if (typeof part.type === "object" && part.type !== null && part.memoizedProps?.value === host)
			return part.type as Context<PageHost>;
		part = part.return;
	}
	return undefined;
}
