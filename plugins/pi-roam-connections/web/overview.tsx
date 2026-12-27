// The first page, the same in a person's settings and in a place's: what is connected, whose it is, and what could be
// added. In a place's it shows of the shared ones those of the place.
import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ChevronRightIcon,
	GroupIcon,
	LockIcon,
	SearchField,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { FEATURED, type PackService } from "../added.ts";
import type { Connection, ConnectionsId } from "../contract.ts";
import { messages } from "../messages.ts";
import { SERVICE_IDS, type ServiceId } from "../services.ts";
import { useWords } from "./drawn.tsx";
import { featuredLine, Tile, Titled, useServiceWords } from "./parts.tsx";
import type { Place } from "./places.ts";
import styles from "./styles.module.css";

export const SECTION = "edgardo-connections";

/** The accounts of each service together, in the order they came. */
export function byService(connections: readonly Connection[]): readonly (readonly Connection[])[] {
	const found = new Map<ServiceId, Connection[]>();
	for (const one of connections) found.set(one.service, [...(found.get(one.service) ?? []), one]);
	return [...found.values()];
}
/** What is wrong with an account, as a text's name. */
export const troubleOf = ({ added, status }: Connection) =>
	status === "again"
		? ("lapsed" as const)
		: status === "failed"
			? ("cantReach" as const)
			: status === "unclaimed"
				? ("isOff" as const)
				: status === "off" && added?.signIn !== "none"
					? ("notSignedIn" as const)
					: undefined;

/** The place whose settings show this page: what is shared there opens on it. */
export interface Here {
	readonly workspace: WorkspaceId;
	/** The connections opened there, which can also come from a place above. */
	readonly list?: { readonly thing: ConnectionsId; readonly connections: readonly Connection[] } | undefined;
	readonly onShared: (thing: ConnectionsId, service: ServiceId) => void;
}

export function Overview({
	connections,
	here,
	onAdd,
	onConnect,
	onLook,
	onOpen,
	onPack,
	onSignIn,
	places,
	problem,
	services = [],
}: {
	/** The person's own. */
	readonly connections: readonly Connection[];
	/** The place whose settings this is in, `undefined` in the person's own. */
	readonly here: Here | undefined;
	readonly places: readonly Place[] | undefined;
	readonly onAdd: (words: string) => void;
	readonly onConnect: (service: ServiceId) => void;
	readonly onLook: (one: (typeof FEATURED)[number]) => void;
	readonly onOpen: (service: ServiceId) => void;
	readonly onPack: (one: PackService) => void;
	readonly onSignIn: (one: Connection) => void;
	readonly problem: React.ReactNode;
	/** Those a pack brings. */
	readonly services?: readonly PackService[];
}) {
	const { t } = useMessages(messages);
	const words = useServiceWords();
	const say = useWords();
	const links = useLinks();
	const own = byService(connections);
	const list = here?.list;
	const shared = [
		...(here && list ? [{ ...list, name: "", workspace: here.workspace }] : []),
		...(places ?? []).filter(
			({ thing, workspace }) => !here || (here.workspace === workspace && thing !== list?.thing),
		),
	].filter((one) => one.connections.length > 0);
	const has = (url: string) => connections.some(({ added }) => added?.url === url);
	const offered = services.filter(
		({ pack, url }) => !has(url) && !connections.some(({ added }) => added?.pack === pack),
	);
	const rows = own.map((accounts) => {
		const [first] = accounts as [Connection];
		const { title } = words(first.service, first.added);
		const lapsed = accounts.find((one) => troubleOf(one) !== undefined);
		const trouble = lapsed && troubleOf(lapsed);
		return (
			<li className={styles.item} data-service={first.service} key={first.service}>
				<button className={styles.row} onClick={() => onOpen(first.service)} type="button">
					<Tile name={title} service={first.service} url={first.added?.url} />
					<span className={styles.words}>
						<span>{title}</span>
						{trouble ? (
							<span className={styles.warning}>{t(trouble)}</span>
						) : (
							<Addresses accounts={accounts} title={title} />
						)}
					</span>
					{accounts.length > 1 ? <span className={styles.count}>{t("accounts", accounts.length)}</span> : null}
					{lapsed ? <span className={styles.room} /> : null}
					<ChevronRightIcon />
				</button>
				{lapsed ? (
					<span className={styles.over}>
						<Button hierarchy="secondary" onClick={() => onSignIn(lapsed)}>
							{t(lapsed.status === "failed" ? "retry" : "signInAgain")}
						</Button>
					</span>
				) : null}
			</li>
		);
	});
	return (
		<div className={styles.page}>
			<SearchField
				autoFocus={false}
				clearLabel={t("clearSearch")}
				onChange={onAdd}
				placeholder={t("findPlaceholder")}
				value=""
			/>
			{problem}
			{rows.length > 0 ? (
				<Titled icon={<LockIcon />} quiet={t("onlyYouLine")} title={t("onlyYou")}>
					<ul className={styles.box}>{rows}</ul>
				</Titled>
			) : null}
			{shared.length > 0 ? (
				<Titled icon={<GroupIcon />} quiet={t("withTeamLine")} title={t("withTeam")}>
					<ul className={styles.box}>
						{shared.flatMap(({ connections: there, name, thing, workspace }) =>
							byService(there).map((accounts) => {
								const [first] = accounts as [Connection];
								const { title } = words(first.service, first.added);
								const trouble = accounts.map(troubleOf).find(Boolean);
								const row = (
									<>
										<Tile name={title} service={first.service} url={first.added?.url} />
										<span className={styles.words}>
											<span>{title}</span>
											{trouble ? (
												<span className={styles.warning}>{t(trouble)}</span>
											) : (
												<Addresses accounts={accounts} title={title} />
											)}
										</span>
										{here ? null : <span className={styles.count}>{t("inPlace", name)}</span>}
										<ChevronRightIcon />
									</>
								);
								return (
									<li className={styles.item} key={`${thing} ${first.service}`}>
										{here ? (
											<button
												className={styles.row}
												onClick={() => here.onShared(thing!, first.service)}
												type="button"
											>
												{row}
											</button>
										) : (
											<a
												className={styles.row}
												href={links.href({ kind: "thing", workspace, thing: thing! }, { kind: "settings" })}
											>
												{row}
											</a>
										)}
									</li>
								);
							}),
						)}
					</ul>
				</Titled>
			) : null}
			{rows.length === 0 && shared.length === 0 ? <p className={styles.quiet}>{t("friendly")}</p> : null}
			<Titled
				end={
					<button className={styles.linkButton} onClick={() => onAdd("")} type="button">
						{t("browseAll")}
					</button>
				}
				title={t("addHeading")}
			>
				<ul className={styles.two}>
					{SERVICE_IDS.filter((service) => !connections.some((one) => one.service === service)).map((service) => (
						<Offered key={service} onConnect={() => onConnect(service)} service={service} {...words(service)} />
					))}
					{offered.map((one) => (
						<Offered
							key={one.pack}
							line={one.line ? say(one.line) : t(one.url ? "withOwnApp" : "ownAddressLine")}
							onConnect={() => onPack(one)}
							service=""
							title={one.title}
							url={one.url}
						/>
					))}
					{FEATURED.filter(({ url }) => !has(url)).map((one) => (
						<Offered
							key={one.url}
							line={t(featuredLine(one.name))}
							onConnect={() => onLook(one)}
							service=""
							title={one.name}
							url={one.url}
						/>
					))}
				</ul>
			</Titled>
			{here || shared.length === 0 ? <p className={styles.quiet}>{t(here ? "toMineAll" : "toShared")}</p> : null}
		</div>
	);
}

/** An added service's accounts have names Pi gave them: one alone says nothing its title doesn't. */
function Addresses({ accounts, title }: { readonly accounts: readonly Connection[]; readonly title: string }) {
	const { t } = useMessages(messages);
	const names = accounts.map(({ name }) => name).filter((name) => name !== "" && name !== title);
	return <span className={styles.address}>{names.length > 0 ? names.join(", ") : t("connected")}</span>;
}

function Offered({
	line,
	onConnect,
	service,
	title,
	url,
}: {
	readonly line: string;
	readonly onConnect: () => void;
	readonly service: ServiceId;
	readonly title: string;
	readonly url?: string;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.offered}>
			<Tile name={title} service={service} url={url} />
			<span className={styles.words}>
				<span>{title}</span>
				<span className={styles.quiet}>{line}</span>
			</span>
			<Button aria-label={t("connectName", title)} hierarchy="secondary" onClick={onConnect}>
				{t("connect")}
			</Button>
		</li>
	);
}
