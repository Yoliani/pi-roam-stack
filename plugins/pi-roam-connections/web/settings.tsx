// The connections page: in a person's own settings, and in a place's with what is shared there.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type RouteShape,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useHostedRoute,
	useLinks,
	useMessages,
	useNames,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, meRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import type { PreferenceSectionProps } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { AccountId, Line } from "../activity.ts";
import type { Added } from "../added.ts";
import {
	type Connection,
	type ConnectionsId,
	ConnectionsKind,
	Mine,
	type PersonalKind,
	type SignInNow,
} from "../contract.ts";
import { messages } from "../messages.ts";
import { builtIn, type ProviderId, SERVICES, type ServiceId } from "../services.ts";
import { AddPage, foundOf, KeySheet, lookAtPack, useLook } from "./add.tsx";
import { ConnectPage } from "./connect.tsx";
import { type Here, Overview } from "./overview.tsx";
import { Back, useServiceWords } from "./parts.tsx";
import { type At, type Edit, type Manage, MINE, usePlaces } from "./places.ts";
import { SECTION } from "./section.ts";
import { ServicePage } from "./service.tsx";
import { Setup } from "./setup.tsx";
import styles from "./styles.module.css";
import { useConnect, type Wanted } from "./use-connect.ts";

type Page =
	| { readonly kind: "overview" }
	| { readonly kind: "service"; readonly service: ServiceId }
	| { readonly kind: "connect"; readonly service: ServiceId; readonly another?: true }
	| { readonly kind: "add" };
const OVERVIEW: Page = { kind: "overview" };
/** The place whose settings a page is in. */
interface InHere extends Here {
	/** Goes to the account a sign-in brought when that is one of this place or the person's own. */
	readonly takes: (signIn: SignInNow) => boolean;
}
/** The page's own segments of the address: anything unknown is the first page. */
const shape: RouteShape<Page> = {
	parse: ([kind, service, ...rest]) => {
		if (kind === undefined) return { value: OVERVIEW, inner: [] };
		if (kind === "add" && service === undefined) return { value: { kind }, inner: [] };
		if (kind === "connect" && service && rest.length === 1 && rest[0] === "another")
			return { value: { kind, service, another: true }, inner: [] };
		if (rest.length > 0) return undefined;
		if ((kind === "service" || kind === "connect") && service) return { value: { kind, service }, inner: [] };
		return undefined;
	},
	format: (page) => {
		if (page.kind === "overview") return [];
		if (page.kind === "add") return ["add"];
		return [page.kind, page.service, ...(page.kind === "connect" && page.another ? ["another"] : [])];
	},
};
/** Opens the person's own settings on a page of their connections, over what they look at. */
export const openMine = (page: Page = OVERVIEW) =>
	openModalRoute(MeModalRoute, [...meRoute.format({ kind: "section", name: SECTION }), ...shape.format(page)]);

/** The section "Connections" in the person's own settings. */
export function MyConnections({ onPiece, piece }: PreferenceSectionProps) {
	const route = useHostedRoute(shape, piece, onPiece);
	return <Own onPage={route.replace} page={route.value} />;
}

/** The settings of the thing all people's own accounts hang on, which every place has. */
export const PersonalSettings = ({ workspace }: ThingSettingsProps<typeof PersonalKind>) => (
	<InPlace readOnly={false} workspace={workspace} />
);

/** The settings of a place's connections. */
export function ConnectionsSettings({ held, readOnly, thing, workspace }: ThingSettingsProps<typeof ConnectionsKind>) {
	const connections = useWatch(held.can.read?.connections);
	return connections ? <InPlace list={{ thing, connections }} readOnly={readOnly} workspace={workspace} /> : null;
}

/** The same page as in the person's own settings, and what is shared with this place. */
function InPlace({ list, readOnly, workspace }: Pick<Here, "list" | "workspace"> & { readonly readOnly: boolean }) {
	/** The shared connections it shows, `undefined` while it shows the person's own or the first page. */
	const [thing, setThing] = useState<ConnectionsId>();
	const [page, setPage] = useState(OVERVIEW);
	const onShared = (to: ConnectionsId, service: ServiceId) => {
		setThing(to);
		setPage({ kind: "service", service });
	};
	const here: InHere = {
		workspace,
		list,
		onShared,
		takes: (one) => {
			if (one.thing && one.workspace !== workspace) return false;
			setThing(one.thing || undefined);
			setPage({ kind: "service", service: one.service });
			return true;
		},
	};
	if (thing === undefined) return <Own here={here} onPage={setPage} page={page} />;
	return (
		<Shared
			here={here}
			key={thing}
			onPage={(to) => {
				setPage(to);
				if (to.kind === "overview") setThing(undefined);
			}}
			page={page}
			readOnly={readOnly}
			thing={thing}
		/>
	);
}

function Own({
	here,
	onPage,
	page,
}: {
	readonly here?: InHere;
	readonly onPage: (page: Page) => void;
	readonly page: Page;
}) {
	const hold = useHeld(Mine, {}, ["connections", "clients", "activity"]);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	const { data, plain } = hold.held;
	return (
		<Pages
			activity={data.activity}
			at={MINE}
			clients={data.clients}
			connections={data.connections}
			here={here}
			manage={plain}
			onPage={onPage}
			page={page}
			place={undefined}
			takeBack={undefined}
		/>
	);
}

function Shared({
	here,
	onPage,
	page,
	readOnly,
	thing,
}: {
	readonly here: InHere;
	readonly onPage: (page: Page) => void;
	readonly page: Page;
	readonly readOnly: boolean;
	readonly thing: ConnectionsId;
}) {
	const names = useNames();
	const { workspace } = here;
	const place = useWorkspace(workspace, ["info"]);
	const hold = useHeld(ConnectionsKind.contract, { workspace, thing }, []);
	const can = hold.kind === "ready" ? hold.held.can : undefined;
	const connections = useWatch(can?.read?.connections);
	const edit = readOnly ? undefined : can?.edit;
	const clients = useWatch(edit?.clients);
	const activity = useWatch(edit?.activity);
	const service = page.kind === "service" ? page.service : undefined;
	const there = connections?.some((one) => one.service === service);
	/** Whether its accounts were here: one just connected can come after its page. */
	const had = useRef<ServiceId>(undefined);
	const back = useEffectEvent(() => onPage(OVERVIEW));
	useEffect(() => {
		if (there) had.current = service;
		else if (service !== undefined && had.current === service) back();
	}, [service, there]);
	if (hold.kind === "failed")
		return (
			<div className={styles.page}>
				<Back onBack={() => onPage(OVERVIEW)} />
				<ErrorLine text={hold.error} />
			</div>
		);
	if (!connections || (edit && !clients)) return null;
	const info = place.kind === "ready" ? place.held.data.info : undefined;
	return (
		<Pages
			activity={activity}
			at={{ kind: "shared", workspace, thing }}
			clients={clients ?? []}
			connections={connections}
			here={here}
			manage={edit}
			onPage={onPage}
			page={page}
			place={{ workspace, name: info ? names.place(info.kind, info.name) : "" }}
			takeBack={edit?.takeBack}
		/>
	);
}

function Pages({
	activity,
	at,
	clients,
	connections,
	here,
	manage,
	onPage,
	page,
	place,
	takeBack,
}: {
	readonly activity: readonly Line[] | undefined;
	readonly at: At;
	readonly clients: readonly ProviderId[];
	readonly connections: readonly Connection[];
	readonly here: InHere | undefined;
	readonly manage: Manage | undefined;
	readonly onPage: (page: Page) => void;
	readonly page: Page;
	readonly place: { readonly workspace: WorkspaceId; readonly name: string } | undefined;
	readonly takeBack: Edit["takeBack"] | undefined;
}) {
	const { t } = useMessages(messages);
	const places = usePlaces();
	const retry = useAction(manage);
	const [words, setWords] = useState("");
	/** The pack whose service was pressed on the first page. */
	const [pack, setPack] = useState<string>();
	const [offer, setOffer] = useState<Added>();
	const [setup, setSetup] = useState<Wanted>();
	const [keyFor, setKeyFor] = useState<Wanted & { readonly added: Added }>();
	const links = useLinks();
	const wordsOf = useServiceWords();
	const [landed, setLanded] = useState<AccountId>();
	/** To the page an account is on: it shows by itself what came last. */
	const toAccount = (signIn: SignInNow) => {
		if (here?.takes(signIn)) return;
		const { thing, workspace } = signIn;
		// What is left behind doesn't offer to connect it again.
		onPage(OVERVIEW);
		if (thing && workspace) links.open({ kind: "thing", workspace, thing }, { kind: "settings" });
		else openMine();
	};
	const connecting = useConnect({
		at,
		onBack: ({ again, service }) => onPage({ kind: again ? "service" : "connect", service }),
		onElsewhere: toAccount,
		onHere: ({ account, service }) => {
			setLanded(account);
			onPage({ kind: "service", service });
		},
	});
	const { mine, result } = connecting;
	const looking = useLook(manage, (added) => {
		setOffer(added);
		onPage({ kind: "connect", service: added.service });
	});
	const addedOf = (service: ServiceId) =>
		connections.find((one) => one.service === service)?.added ??
		(offer?.service === service ? offer : undefined) ??
		[connecting.now, connecting.problem].find((one) => one?.service === service)?.added ??
		mine.find((one) => one.service === service)?.added;
	/** In the press itself. Google's client comes first, once. */
	const connect = (wanted: Wanted) => {
		const known = builtIn(wanted.service);
		if (known && !clients.includes(SERVICES[known].provider)) setSetup(wanted);
		else connecting.start(wanted);
	};
	const signIn = ({ account, added, service, status }: Connection) => {
		// Whoever it was gets it back among their own accounts.
		if (status === "unclaimed" && builtIn(service)) return onPage({ kind: "connect", service });
		onPage({ kind: "service", service });
		if (status === "failed" || added?.signIn === "none")
			return void (manage && retry.run((ctx) => manage.reconnect({ account }, ctx)));
		if (added?.signIn === "key") return setKeyFor({ at, service, account, added });
		// The app itself is wrong: that page takes another one.
		if (added?.signIn === "app" && connecting.problem?.why === "wrongApp")
			return onPage({ kind: "connect", service });
		connect({ at, service, account });
	};
	const toService = (service: ServiceId) => {
		setLanded(undefined);
		onPage({ kind: "service", service });
	};
	/** How a sign-in ended that another window, or one closed since, started. */
	const news = () => {
		if (!result) return null;
		const { added, service, status } = result;
		const { title } = wordsOf(service, added ?? mine.find((one) => one.service === service)?.added);
		if (status === "done")
			return (
				<output className={styles.news}>
					<span>{t("nowConnected", title)}</span>
					<Button hierarchy="secondary" onClick={() => connecting.show(result)}>
						{t("show")}
					</Button>
				</output>
			);
		return (
			<div className={styles.news}>
				<ErrorLine text={`${t("didntConnect", title)} ${t(result.why ?? "unfinished")}`} />
				<Button hierarchy="secondary" onClick={() => connecting.show(result)}>
					{t("retry")}
				</Button>
			</div>
		);
	};
	const shown = () => {
		if (page.kind === "add" && manage)
			return (
				<AddPage
					looking={looking}
					manage={manage}
					onBack={() => {
						setWords("");
						onPage(OVERVIEW);
					}}
					onConnect={(service) => onPage({ kind: "connect", service })}
					onWords={setWords}
					open={pack}
					services={connecting.services}
					words={words}
				/>
			);
		if (page.kind === "connect" && manage && (builtIn(page.service) || addedOf(page.service))) {
			const { service } = page;
			const added = addedOf(service);
			return (
				<ConnectPage
					added={added}
					another={page.another === true}
					connecting={connecting}
					mine={mine}
					onBack={() =>
						connections.some((one) => one.service === service) ? toService(service) : onPage(OVERVIEW)
					}
					onConnect={(wanted) => connect({ ...wanted, service, ...(added ? { added } : {}) })}
					onSetup={(to) => setSetup({ at: to, service })}
					places={places}
					service={service}
					start={here?.workspace}
				/>
			);
		}
		const accounts = page.kind === "service" ? connections.filter((one) => one.service === page.service) : [];
		if (page.kind === "service" && accounts.length > 0) {
			const { service } = page;
			const known = builtIn(service);
			const main = accounts.find(({ standard }) => standard);
			return (
				<ServicePage
					accounts={accounts}
					activity={activity}
					connecting={connecting}
					landed={landed}
					manage={manage}
					onAnother={() => onPage({ kind: "connect", service, ...(known ? {} : { another: true }) })}
					onBack={() => {
						setLanded(undefined);
						onPage(OVERVIEW);
					}}
					onClient={
						known && main && clients.includes(SERVICES[known].provider)
							? () => setSetup({ at, service, account: main.account })
							: undefined
					}
					onSending={({ account }) => connect({ at, service, account, sending: true })}
					onSignIn={signIn}
					place={place?.name}
					places={places}
					service={service}
					takeBack={takeBack}
				/>
			);
		}
		// Shared accounts have no first page of their own: they stand on the person's.
		if (place) return null;
		return (
			<Overview
				connections={connections}
				here={here}
				onAdd={(text) => {
					setPack(undefined);
					setWords(text);
					onPage({ kind: "add" });
				}}
				onConnect={(service) => onPage({ kind: "connect", service })}
				onLook={(one) => looking.look(one.url, foundOf(one))}
				onOpen={toService}
				onPack={(one) => {
					if (one.url) return lookAtPack(looking, one);
					setPack(one.pack);
					setWords(one.title);
					onPage({ kind: "add" });
				}}
				onSignIn={signIn}
				places={places}
				problem={
					looking.at ? (
						<p aria-live="polite" className={styles.quiet}>
							{t("connecting")}
						</p>
					) : looking.failed ? (
						<ErrorLine text={t(looking.failed.why)} />
					) : (
						news()
					)
				}
				services={connecting.services}
			/>
		);
	};
	const provider = setup && builtIn(setup.service);
	return (
		<>
			{shown()}
			{setup && provider ? (
				<Setup
					onClose={() => setSetup(undefined)}
					onReady={(client) => connecting.start({ ...setup, client })}
					provider={SERVICES[provider].provider}
				/>
			) : null}
			{keyFor ? (
				<KeySheet
					header={keyFor.added.header.name}
					onClose={() => setKeyFor(undefined)}
					onKey={(key) => {
						const { added: _known, ...wanted } = keyFor;
						connecting.start({ ...wanted, key });
					}}
					title={keyFor.added.title}
				/>
			) : null}
		</>
	);
}
