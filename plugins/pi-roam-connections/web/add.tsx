// Finding a service: Pi's own, a few well-known ones, a public directory, or an address. What the directory says is text
// by others, shown as plain text beside the server's real address; the server itself is asked before anything is added.
import { Button, Input } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	OpenInNewIcon,
	PublicIcon,
	RowSheet,
	SearchField,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { type Added, BEARER, FEATURED, type Found, hostOf, type PackService, type Unfit } from "../added.ts";
import { messages } from "../messages.ts";
import { SERVICE_IDS, SERVICES, type ServiceId } from "../services.ts";
import { Back, Tile, Titled } from "./parts.tsx";
import type { Manage } from "./places.ts";
import styles from "./styles.module.css";

const DIRECTORY = "https://integrations.sh";
/** How long nobody types before the directory is asked. */
const STILL_MS = 500;

export const foundOf = ({ domain, name, url }: (typeof FEATURED)[number]): Found => ({
	name,
	about: "",
	domain,
	url,
	header: BEARER,
	keyed: false,
});

export type Look = {
	/** The address being asked now. */
	readonly at: string;
	readonly failed: { readonly at: string; readonly why: Unfit | "lookFailed" } | undefined;
	/** `pack`: for a service used through that pack's actions. */
	look(url: string, found?: Found, pack?: string): void;
};
/** Asks a server what signing in to it takes. */
export function useLook(manage: Manage | undefined, onOffer: (added: Added) => void): Look {
	const action = useAction(manage);
	const [at, setAt] = useState("");
	const [failed, setFailed] = useState<Look["failed"]>();
	/** The answer to an earlier press doesn't count any more. */
	const turn = useRef(0);
	return {
		at,
		failed,
		look: async (url, found, pack) => {
			if (!manage) return;
			const mine = ++turn.current;
			setFailed(undefined);
			setAt(url);
			const result = await action.overlap((ctx) =>
				manage.look({ url, ...(found ? { found } : {}), ...(pack ? { pack } : {}) }, ctx),
			);
			if (turn.current !== mine) return;
			setAt("");
			if (result.kind !== "done") setFailed({ at: url, why: "lookFailed" });
			else if (result.value.unfit) setFailed({ at: url, why: result.value.unfit });
			else onOffer(result.value.added);
		},
	};
}

export function AddPage({
	looking,
	manage,
	onBack,
	onConnect,
	onWords,
	open,
	services = [],
	words,
}: {
	readonly looking: Look;
	readonly manage: Manage;
	readonly onBack: () => void;
	readonly onConnect: (service: ServiceId) => void;
	readonly onWords: (words: string) => void;
	/** The pack whose service was pressed: its address is asked for at once. */
	readonly open?: string | undefined;
	/** Those used through a pack's actions. */
	readonly services?: readonly PackService[];
	readonly words: string;
}) {
	const { t } = useMessages(messages);
	const searching = useAction(manage);
	const [found, setFound] = useState<{ readonly words: string; readonly all: readonly Found[] | undefined }>();
	const [address, setAddress] = useState("");
	const [byAddress, setByAddress] = useState(false);
	const wanted = words.trim();
	const latest = useRef("");
	latest.current = wanted;
	const search = useEffectEvent(async () => {
		const result = await searching.overlap((ctx) => manage.search({ words: wanted }, ctx));
		if (latest.current === wanted)
			setFound({ words: wanted, all: result.kind === "done" ? result.value : undefined });
	});
	useEffect(() => {
		if (wanted.length < 2) return;
		const timer = setTimeout(() => void search(), STILL_MS);
		return () => clearTimeout(timer);
	}, [wanted]);

	const matches = (name: string) => name.toLowerCase().includes(wanted.toLowerCase());
	const known = SERVICE_IDS.filter((service) => matches(SERVICES[service].title));
	const featured = FEATURED.filter(({ name }) => matches(name));
	const packed = services.filter(({ title }) => matches(title));
	const answered = wanted.length >= 2 && found?.words === wanted ? found : undefined;
	const hits = (answered?.all ?? []).filter(({ url }) => !featured.some((one) => one.url === url));
	const usable = hits.filter(({ url }) => url !== "");
	const others = hits.filter(({ url }) => url === "");
	const hit = (one: Found, about: string) => (
		<Hit
			key={`${one.domain} ${one.url}`}
			about={one.about}
			failed={looking.failed?.at === one.url ? t(looking.failed.why) : undefined}
			line={about}
			name={one.name}
			onConnect={() => looking.look(one.url, one)}
			pending={looking.at === one.url}
			service=""
			url={one.url}
		/>
	);
	return (
		<div className={styles.page}>
			<Back onBack={onBack} title={t("addTitle")} />
			<SearchField
				clearLabel={t("clearSearch")}
				onChange={onWords}
				placeholder={t("findPlaceholder")}
				value={words}
			/>
			{known.length + featured.length + packed.length + usable.length > 0 ? (
				<Titled title={t("direct")}>
					<ul className={styles.box}>
						{known.map((service) => (
							<Hit
								key={service}
								line={`${hostOf(SERVICES[service].url)} · ${t("onItsPage")}`}
								name={SERVICES[service].title}
								onConnect={() => onConnect(service)}
								service={service}
							/>
						))}
						{featured.map((one) => hit(foundOf(one), `${hostOf(one.url)} · ${t("onItsPage")}`))}
						{packed.map((one) => (
							<OwnAddress key={one.pack} looking={looking} one={one} open={one.pack === open} />
						))}
						{usable.map((one) => hit(one, hostOf(one.url)))}
					</ul>
				</Titled>
			) : null}
			{wanted.length >= 2 && !answered ? (
				<p aria-live="polite" className={styles.quiet}>
					{t("searching")}
				</p>
			) : null}
			{answered && !answered.all ? <ErrorLine text={t("searchFailed")} /> : null}
			{answered?.all && known.length + featured.length + packed.length + hits.length === 0 ? (
				<p className={styles.quiet}>{t("nothingFound")}</p>
			) : null}
			{others.length > 0 ? (
				<Titled title={t("notYet")}>
					<ul className={`${styles.box} ${styles.greyed}`}>
						{others.map((one) => (
							<Hit key={one.domain} line={t("notYetLine")} name={one.name} service="" />
						))}
					</ul>
				</Titled>
			) : null}
			<div className={styles.section}>
				<p className={styles.quiet}>
					{t("notListed")}{" "}
					<button className={styles.linkButton} onClick={() => setByAddress(true)} type="button">
						{t("withAddress")}
					</button>
				</p>
				{byAddress ? (
					<form
						className={styles.paste}
						onSubmit={(event) => {
							event.preventDefault();
							looking.look(address);
						}}
					>
						<Input
							aria-label={t("addressLabel")}
							autoComplete="off"
							autoFocus
							inputMode="url"
							onChange={(event) => setAddress(event.currentTarget.value)}
							placeholder="https://mcp.example.com/mcp"
							value={address}
						/>
						<Button
							disabled={address.trim() === ""}
							hierarchy="secondary"
							pending={looking.at !== "" && looking.at === address}
							type="submit"
						>
							{t("pasteSend")}
						</Button>
					</form>
				) : null}
				{byAddress && looking.failed && looking.failed.at === address ? (
					<ErrorLine text={t(looking.failed.why)} />
				) : null}
				<p className={styles.quiet}>
					{t("directoryLine")}{" "}
					<a className={styles.link} href={DIRECTORY} rel="noopener noreferrer" target="_blank">
						integrations.sh <OpenInNewIcon />
					</a>
				</p>
			</div>
		</div>
	);
}

/** An MCP server is found by its address, a pack's own actions by the pack. */
export const lookAtPack = (looking: Look, { mcp, pack, url }: PackService) =>
	looking.look(url, undefined, mcp ? undefined : pack);

/** A service used through a pack's actions. Where everybody has an address of their own, it is asked for first. */
function OwnAddress({
	looking,
	one,
	open,
}: {
	readonly looking: Look;
	readonly one: PackService;
	readonly open: boolean;
}) {
	const { t } = useMessages(messages);
	const { app, pack, title, url } = one;
	const [asked, setAsked] = useState(open);
	const [address, setAddress] = useState("");
	const at = url || address;
	const failed = at !== "" && looking.failed?.at === at ? t(looking.failed.why) : undefined;
	return (
		<Hit
			failed={failed}
			line={!url ? t("ownAddressLine") : app ? `${hostOf(url)} · ${t("withOwnApp")}` : hostOf(url)}
			name={title}
			onConnect={() => (url ? lookAtPack(looking, one) : setAsked(true))}
			pending={at !== "" && looking.at === at}
			service=""
			url={url}
		>
			{asked ? (
				<form
					className={styles.paste}
					onSubmit={(event) => {
						event.preventDefault();
						looking.look(address, undefined, pack);
					}}
				>
					<Input
						aria-label={t("ownAddress", title)}
						autoComplete="off"
						autoFocus
						inputMode="url"
						onChange={(event) => setAddress(event.currentTarget.value)}
						placeholder={`https://${pack}.example.com`}
						value={address}
					/>
					<Button disabled={address.trim() === ""} hierarchy="secondary" type="submit">
						{t("pasteSend")}
					</Button>
				</form>
			) : null}
		</Hit>
	);
}

function Hit({
	about,
	children,
	failed,
	line,
	name,
	onConnect,
	pending = false,
	service,
	url,
}: {
	readonly about?: string;
	readonly children?: ReactNode;
	readonly failed?: string | undefined;
	readonly line: string;
	readonly name: string;
	/** Left out for one that can't be connected. */
	readonly onConnect?: () => void;
	readonly pending?: boolean;
	readonly service: ServiceId;
	readonly url?: string;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.item}>
			<div className={styles.row}>
				<Tile name={name} service={service} url={url} />
				<span className={styles.words}>
					<span>{name}</span>
					<span className={styles.quiet}>{line}</span>
					{about ? <span className={styles.about}>{about}</span> : null}
				</span>
				{onConnect ? (
					<Button aria-label={t("connectName", name)} hierarchy="secondary" onClick={onConnect} pending={pending}>
						{t("connect")}
					</Button>
				) : null}
			</div>
			{children}
			{failed ? <ErrorLine text={failed} /> : null}
		</li>
	);
}

/** Another key for a service that is there already: hidden, and gone from the page once it is sent. */
export function KeySheet({
	header,
	onClose,
	onKey,
	title,
}: {
	readonly header: string;
	readonly onClose: () => void;
	readonly onKey: (key: string) => void;
	readonly title: string;
}) {
	const { t } = useMessages(messages);
	const [key, setKey] = useState("");
	return (
		<RowSheet Icon={PublicIcon} line={t("needsKey")} onClose={onClose} title={title}>
			{({ close }) => (
				<form
					className={styles.section}
					onSubmit={(event) => {
						event.preventDefault();
						onKey(key);
						setKey("");
						close();
					}}
				>
					<Input
						aria-label={t("keyLabel")}
						autoComplete="off"
						onChange={(event) => setKey(event.currentTarget.value)}
						placeholder={t("keyLabel")}
						type="password"
						value={key}
					/>
					<p className={styles.quiet}>{t("keyLine", header)}</p>
					<div className={styles.actions}>
						<Button hierarchy="tertiary" onClick={close}>
							{t("cancel")}
						</Button>
						<Button disabled={key.trim() === ""} hierarchy="primary" type="submit">
							{t("connect")}
						</Button>
					</div>
				</form>
			)}
		</RowSheet>
	);
}
