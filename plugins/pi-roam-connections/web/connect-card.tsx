// The card an agent gets a person when it needs a service: what it is, what agents may do there at first, and the same
// choice and sign-in as on the connections page. Nothing on it comes from the agent but which service it is.
import { Button, Stack } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	ErrorLine,
	type RequestFormProps,
	Share,
	SheetFrame,
	useHeld,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { Added } from "../added.ts";
import { FEATURED } from "../added.ts";
import { connectable, isOf, isSignedOut } from "../connectable.ts";
import { type Connection, Mine, OwnChat } from "../contract.ts";
import { messages } from "../messages.ts";
import { visible } from "../pack.ts";
import type { ConnectAnswer, ConnectInput } from "../requests.ts";
import { builtIn, SERVICES } from "../services.ts";
import { foundOf, KeySheet, lookAtPack, useLook } from "./add.tsx";
import { ConnectPage } from "./connect.tsx";
import { Progress, Tile, useServiceWords } from "./parts.tsx";
import { type At, MINE, usePlaces } from "./places.ts";
import { Setup } from "./setup.tsx";
import styles from "./styles.module.css";
import { useConnect, type Wanted } from "./use-connect.ts";

type Props = RequestFormProps<ConnectInput, ConnectAnswer>;

export function ConnectDescription({ input: { account, service } }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return t(account ? "connectAskAgain" : "connectAsk", visible(service));
}

export function ConnectForm(form: Props) {
	const { t } = useMessages(messages);
	const { canAnswer, input, status } = form;
	// Nothing live for whoever can't answer it: how it went, in a line.
	if (canAnswer) return <Asking {...form} />;
	return (
		<span className={styles.whose}>
			{status === "resolved" ? <CheckIcon /> : null}
			<span className={styles.quiet}>
				{t(
					status === "open" ? "connectWaits" : status === "resolved" ? "nowConnected" : "connectNo",
					input.service,
				)}
			</span>
		</span>
	);
}

function Asking({ answer, decline, failed, input, pending, request, session }: Props) {
	const { t } = useMessages(messages);
	const words = useServiceWords();
	const own = useHeld(Mine, {}, ["connections", "clients"]);
	const chat = useHeld(OwnChat, session ? { session } : undefined, ["own"]);
	const places = usePlaces();
	const sheet = useSheet();
	const [offer, setOffer] = useState<Added>();
	/** The person pressed Connect: the choice and the sign-in. */
	const [choosing, setChoosing] = useState(false);
	const [setup, setSetup] = useState<Wanted>();
	const [keyFor, setKeyFor] = useState<Wanted & { readonly added: Added }>();
	const nowhere = () => {};
	const connecting = useConnect({
		asked: request,
		at: MINE,
		onAdded: (account) => void answer({ account }),
		onBack: ({ added, again }) => {
			if (added) setOffer(added);
			setChoosing(!again);
		},
		// Pi answers the request itself, and the card says so then.
		onElsewhere: nowhere,
		onHere: nowhere,
	});
	const looking = useLook(own.kind === "ready" ? own.held.plain : undefined, (added) => {
		setOffer(added);
		setChoosing(true);
	});
	if (own.kind === "failed") return <ErrorLine text={own.error} />;
	if (own.kind !== "ready" || !places) return null;
	const { clients, connections } = own.held.data;
	const alone = chat.kind === "ready" && chat.held.data.own;
	const wanted = connectable(input.service);
	const known = wanted?.service;

	const everywhere: { readonly at: At; readonly one: Connection; readonly may: boolean }[] = [
		...connections.map((one) => ({ at: MINE, one, may: true })),
		...places.flatMap(({ connections, mayShare, thing, workspace }) =>
			thing
				? connections.map((one) => ({ at: { kind: "shared", workspace, thing } as const, one, may: mayShare }))
				: [],
		),
	];
	const before = input.account && everywhere.find(({ one }) => one.account === input.account);
	/** In the press itself. Google's client comes first, once. */
	const start = (one: Wanted) => {
		const service = builtIn(one.service);
		if (service && !clients.includes(SERVICES[service].provider)) setSetup(one);
		else connecting.start(one);
	};
	const buttons = (children?: ReactNode) => (
		<div className={styles.actions}>
			<Button disabled={pending} hierarchy="secondary" onClick={() => void decline()}>
				{t("notNow")}
			</Button>
			{children}
		</div>
	);
	const goOn = ({ account }: Connection) =>
		buttons(
			<Button hierarchy="primary" onClick={() => void answer({ account })} pending={pending}>
				{t("goOn")}
			</Button>,
		);
	const head = (line: string, url?: string) => (
		<div className={styles.whose}>
			<Tile name={input.service} service={known ?? ""} url={url} />
			<span className={styles.quiet}>{line}</span>
		</div>
	);

	const again = () => {
		if (!before)
			return (
				<>
					{head(t("connectCant"))}
					{buttons()}
				</>
			);
		const { at, may, one } = before;
		const { account, added, service } = one;
		const { by } = words(service, added);
		const back = () => {
			const same = { at, service, account, ...(added ? { added } : {}) };
			if (added?.signIn === "key") setKeyFor({ ...same, added });
			else start(same);
		};
		return (
			<>
				{head(`${one.name || input.service} · ${t("connectAgainLine")}`, added?.url)}
				{!isSignedOut(one) ? (
					goOn(one)
				) : may ? (
					<>
						<Progress by={by} connecting={connecting} is={() => true} onSetup={back} />
						{connecting.now
							? null
							: buttons(
									<Button hierarchy="primary" onClick={back}>
										{t(connecting.problem ? "retry" : "signInAgain")}
									</Button>,
								)}
					</>
				) : (
					<>
						<p className={styles.quiet}>{t("connectCant")}</p>
						{buttons()}
					</>
				)}
			</>
		);
	};
	const fresh = () => {
		if (!wanted) return buttons();
		const pack = connecting.services.find((one) => one.pack === wanted.pack);
		const url = wanted.url ?? pack?.url;
		const mine = connections.find((one) => isOf(wanted, one) && one.status === "connected");
		if (mine && !connecting.now)
			return (
				<>
					{head(alone ? mine.name : t("mineNotHere", input.service), url)}
					{alone
						? goOn(mine)
						: buttons(
								<Button hierarchy="primary" onClick={() => sheet.open("share")}>
									{t("privateOpen")}
								</Button>,
							)}
				</>
			);
		const service = known ?? offer?.service;
		if (choosing && service)
			return (
				<ConnectPage
					added={offer}
					alone={alone}
					another={false}
					bare
					connecting={connecting}
					mine={connections}
					onBack={() => setChoosing(false)}
					onConnect={(chosen) => start({ ...chosen, service, ...(offer ? { added: offer } : {}) })}
					onSetup={(at) => setSetup({ at, service })}
					places={places}
					service={service}
					start={undefined}
				/>
			);
		const look = () => {
			if (known) return setChoosing(true);
			const featured = FEATURED.find((one) => one.url === wanted.url);
			if (featured) looking.look(featured.url, foundOf(featured));
			else if (pack) lookAtPack(looking, pack);
		};
		return (
			<>
				{head(t("connectAskLine"), url)}
				<p className={styles.quiet}>
					{t(known === "gmail" ? "startGmail" : known === "drive" ? "startDrive" : "startOther")}
				</p>
				{looking.failed ? <ErrorLine text={t(looking.failed.why)} /> : null}
				{buttons(
					<Button hierarchy="primary" onClick={look} pending={looking.at !== ""}>
						{t("connectName", input.service)}
					</Button>,
				)}
			</>
		);
	};
	const provider = setup && builtIn(setup.service);
	return (
		<Stack align="stretch" gap="small">
			{input.account ? again() : fresh()}
			{failed ? <ErrorLine text={t("answerFailed")} /> : null}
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
						const { added: _known, ...same } = keyFor;
						connecting.start({ ...same, key });
					}}
					title={keyFor.added.title}
				/>
			) : null}
			{session && sheet.isOpen("share") ? (
				<SheetFrame onClose={sheet.close} title={t("privateShare")}>
					<Share inSheet workspace={session} />
				</SheetFrame>
			) : null}
		</Stack>
	);
}
