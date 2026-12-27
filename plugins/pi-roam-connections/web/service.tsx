// One service: its accounts, what agents may do with each, and what happened last.
import { Button, Collapsible, CopyButton, IconButton } from "@earendil-works/elanor-react";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ChatBubbleIcon,
	CheckIcon,
	ConfirmSheet,
	ErrorLine,
	ExpandMoreIcon,
	GroupIcon,
	LockIcon,
	Menu,
	MoreHorizIcon,
	OpenInNewIcon,
	useAction,
	useHost,
	useMe,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import type { AccountId, Line } from "../activity.ts";
import type { Connection } from "../contract.ts";
import { Mine } from "../contract.ts";
import { messages } from "../messages.ts";
import { decideTool, type Rule } from "../rules.ts";
import { builtIn, kindsOf, PROVIDER_TITLES, SAVED_ANSWERS, SERVICES, type ServiceId } from "../services.ts";
import { Activity } from "./activity.tsx";
import { useWords } from "./drawn.tsx";
import { troubleOf } from "./overview.tsx";
import { Back, Progress, Tile, Titled, useServiceWords } from "./parts.tsx";
import { PlaceChoice } from "./place-choice.tsx";
import { atPlace, type Edit, type Manage, type Place, settled } from "./places.ts";
import styles from "./styles.module.css";
import { AddedRules, BuiltInRules } from "./tool-rules.tsx";
import type { Connecting } from "./use-connect.ts";

const SUMS = { allow: "sumAllow", ask: "sumAsk", never: "sumNever" } as const satisfies Record<Rule, string>;
const DONE = { read: "sumRead", draft: "sumDraft", send: "sumSend" } as const;

export function ServicePage({
	accounts,
	activity,
	connecting,
	landed,
	manage,
	onAnother,
	onBack,
	onClient,
	onSending,
	onSignIn,
	place,
	places,
	service,
	takeBack,
}: {
	readonly accounts: readonly Connection[];
	readonly activity: readonly Line[] | undefined;
	readonly connecting: Connecting;
	/** The account a sign-in just brought. */
	readonly landed: AccountId | undefined;
	/** `undefined` where the person may only look. */
	readonly manage: Manage | undefined;
	readonly onAnother: () => void;
	readonly onBack: () => void;
	/** Another client for the provider, `undefined` where there is none yet. */
	readonly onClient: (() => void) | undefined;
	/** The same, asking to send as well. */
	readonly onSending: (one: Connection) => void;
	readonly onSignIn: (one: Connection) => void;
	/** The place these are shared with, `undefined` for the person's own. */
	readonly place: string | undefined;
	readonly places: readonly Place[] | undefined;
	readonly service: ServiceId;
	readonly takeBack: Edit["takeBack"] | undefined;
}) {
	const { t } = useMessages(messages);
	const words = useServiceWords();
	const known = builtIn(service);
	const { line, title } = words(service, accounts[0]?.added);
	const say = useWords();
	const prompts = accounts.find(({ status }) => status === "connected")?.pack?.prompts ?? [];
	const saved = known ? SAVED_ANSWERS[SERVICES[known].provider] : undefined;
	return (
		<div className={styles.page}>
			<Back onBack={onBack} />
			<div className={styles.hero}>
				<Tile large name={title} service={service} url={accounts[0]?.added?.url} />
				<span className={styles.words}>
					<strong>{title}</strong>
					<span className={styles.quiet}>{line}</span>
				</span>
			</div>
			<Titled
				icon={place === undefined ? <LockIcon /> : <GroupIcon />}
				title={t(place === undefined ? "yourAccounts" : "sharedAccounts")}
			>
				<ul className={styles.box}>
					{accounts.map((one) => (
						<AccountRow
							connecting={connecting}
							// Opened anew for the one just connected.
							key={`${one.account} ${one.account === landed}`}
							landed={one.account === landed}
							manage={manage}
							one={one}
							onSending={() => onSending(one)}
							onSignIn={() => onSignIn(one)}
							place={place}
							places={places}
							takeBack={takeBack}
							title={title}
						/>
					))}
					{manage && accounts[0]?.added?.signIn !== "none" ? (
						<li className={styles.item}>
							<button className={styles.row} onClick={onAnother} type="button">
								<span className={styles.initial}>
									<AddIcon />
								</span>
								<span className={styles.words}>{t("anotherAccount")}</span>
							</button>
						</li>
					) : null}
				</ul>
			</Titled>
			{prompts.length > 0 ? (
				<Titled icon={<ChatBubbleIcon />} title={t("tryThis")}>
					<ul className={styles.box}>
						{prompts.map((prompt) => (
							<li className={`${styles.item} ${styles.plain}`} key={prompt.en}>
								<span className={styles.words}>{say(prompt)}</span>
								<CopyButton aria-label={t("copy")} copiedLabel={t("copied")} value={say(prompt)} />
							</li>
						))}
					</ul>
				</Titled>
			) : null}
			{activity ? <Activity accounts={accounts} lines={activity} service={service} /> : null}
			{manage && known && (onClient || saved) ? (
				<Collapsible.Root>
					<Collapsible.Trigger className={styles.advanced}>
						{t("advanced")} <ExpandMoreIcon />
					</Collapsible.Trigger>
					<Collapsible.Panel>
						{onClient ? (
							<div className={styles.plain}>
								<span className={styles.words}>
									<span>{t("client")}</span>
									<span className={styles.quiet}>{t("clientLine")}</span>
								</span>
								<Button hierarchy="secondary" onClick={onClient}>
									{t("replace")}
								</Button>
							</div>
						) : null}
						{saved ? (
							<p className={styles.plain}>
								<a className={styles.link} href={saved} rel="noopener noreferrer" target="_blank">
									{t("googleAnswers", PROVIDER_TITLES[SERVICES[known].provider])} <OpenInNewIcon />
								</a>
							</p>
						) : null}
					</Collapsible.Panel>
				</Collapsible.Root>
			) : null}
		</div>
	);
}

function useSummary() {
	const { t } = useMessages(messages);
	return ({ rules, service, toolRules, tools }: Connection) => {
		const known = builtIn(service);
		if (known) {
			const parts = kindsOf(known).map((kind) => t(SUMS[rules[kind] ?? "never"], t(DONE[kind])));
			const said = parts.join(", ");
			return said.slice(0, 1).toUpperCase() + said.slice(1);
		}
		const all = tools.map((tool) => decideTool({ [service]: toolRules }, service, tool).rule);
		const count = (rule: Rule) => all.filter((one) => one === rule).length;
		return t("sumTools", all.length, count("allow"), count("never"));
	};
}

function AccountRow({
	connecting,
	landed,
	manage,
	one,
	onSending,
	onSignIn,
	place,
	places,
	takeBack,
	title,
}: {
	readonly connecting: Connecting;
	readonly landed: boolean;
	readonly manage: Manage | undefined;
	readonly one: Connection;
	readonly onSending: () => void;
	readonly onSignIn: () => void;
	readonly place: string | undefined;
	readonly places: readonly Place[] | undefined;
	readonly takeBack: Edit["takeBack"] | undefined;
	readonly title: string;
}) {
	const { t } = useMessages(messages);
	const words = useServiceWords();
	const summary = useSummary();
	const me = useMe();
	const action = useAction(manage);
	const [asking, setAsking] = useState<"share" | "back" | "off">();
	const { account, added, by, name, problem, service, standard, status } = one;
	const label = name || title;
	const trouble = troubleOf(one);
	const unclaimed = status === "unclaimed";
	const mine = me?.kind === "person" && me.person === (by as PersonId);
	const known = builtIn(service);
	const { by: provider } = words(service, added);
	const row = useRef<HTMLLIElement>(null);
	useEffect(() => {
		if (landed) row.current?.scrollIntoView({ block: "nearest" });
	}, [landed]);
	return (
		<Collapsible.Root
			className={styles.item}
			data-account={label}
			defaultOpen={standard || landed}
			render={<li ref={row} />}
		>
			<div className={styles.account}>
				<Collapsible.Trigger className={styles.row}>
					<span aria-hidden="true" className={styles.initial}>
						{([...label][0] ?? "?").toUpperCase()}
					</span>
					<span className={styles.words}>
						<span className={styles.named}>
							<span className={styles.address}>{label}</span>
							{standard ? <span className={styles.tag}>{t("standard")}</span> : null}
						</span>
						{trouble ? (
							<span className={styles.warning}>{t(trouble)}</span>
						) : (
							<span className={`${styles.quiet} ${styles.closed}`}>{summary(one)}</span>
						)}
					</span>
					<span className={styles.room} data-narrow="" />
					<ExpandMoreIcon />
				</Collapsible.Trigger>
				{manage ? (
					<span className={styles.over}>
						<Menu.Root>
							<Menu.Trigger
								render={<IconButton aria-label={t("more", label)} density="default" hierarchy="tertiary" />}
							>
								<MoreHorizIcon />
							</Menu.Trigger>
							<Menu.Portal>
								<Menu.Positioner align="end">
									<Menu.Popup>
										{standard || unclaimed ? null : (
											<Menu.Item
												onClick={() => void action.run((ctx) => manage.setStandard({ account }, ctx))}
											>
												{t("makeStandard")}
											</Menu.Item>
										)}
										{unclaimed ? null : (
											<Menu.Item
												onClick={() =>
													added?.signIn === "none"
														? void action.run((ctx) => manage.reconnect({ account }, ctx))
														: onSignIn()
												}
											>
												{t("reconnect")}
											</Menu.Item>
										)}
										{place === undefined ? (
											<Menu.Item onClick={() => setAsking("share")}>{t("shareWithTeam")}</Menu.Item>
										) : mine && !unclaimed && takeBack ? (
											<Menu.Item onClick={() => setAsking("back")}>{t("takeBack")}</Menu.Item>
										) : null}
										<Menu.Item onClick={() => setAsking("off")}>
											{t(known ? "disconnect" : "remove")}
										</Menu.Item>
									</Menu.Popup>
								</Menu.Positioner>
							</Menu.Portal>
						</Menu.Root>
					</span>
				) : null}
			</div>
			{action.error ? <ErrorLine text={action.error} /> : null}
			{landed && !trouble ? (
				<output className={styles.landed}>
					<CheckIcon /> {t("connected")}
				</output>
			) : null}
			<Progress
				by={provider}
				connecting={connecting}
				is={(wanted) => wanted.account === account}
				onAgain={trouble ? undefined : connecting.problem?.sending ? onSending : onSignIn}
				onSetup={onSignIn}
			/>
			{trouble && connecting.now?.account !== account ? (
				<div className={styles.progress}>
					<p className={styles.quiet}>
						{unclaimed
							? t("unclaimedLine")
							: status === "failed"
								? problem
									? t("says", provider, problem)
									: t("failed", title)
								: t(added?.signIn === "key" ? "againKey" : "again", provider)}
					</p>
					{manage ? (
						<Button
							disabled={connecting.now !== undefined || action.pending}
							hierarchy="secondary"
							onClick={onSignIn}
						>
							{t(status === "failed" ? "retry" : "signInAgain")}
						</Button>
					) : null}
				</div>
			) : null}
			<Collapsible.Panel>
				<div className={styles.rules}>
					{unclaimed ? null : known ? (
						<BuiltInRules manage={manage} one={one} onSending={onSending} service={known} />
					) : status === "connected" || one.tools?.length ? (
						<AddedRules manage={manage} one={one} onSending={onSending} />
					) : null}
				</div>
			</Collapsible.Panel>
			{asking === "off" && manage ? (
				<ConfirmSheet
					act={t(known ? "disconnect" : "remove")}
					onClose={() => setAsking(undefined)}
					onConfirm={async (ctx) => void (await manage.disconnect({ account }, ctx))}
					text={t(known ? "disconnectText" : "removeText", label)}
					title={t(known ? "disconnectTitle" : "removeTitle", label)}
				/>
			) : null}
			{asking === "back" && takeBack ? (
				<ConfirmSheet
					act={t("takeBack")}
					danger={false}
					onClose={() => setAsking(undefined)}
					onConfirm={async (ctx) => void (await takeBack({ account }, ctx))}
					text={t("takeBackText", place ?? "")}
					title={label}
				/>
			) : null}
			{asking === "share" ? (
				<Share label={label} onClose={() => setAsking(undefined)} one={one} places={places} />
			) : null}
		</Collapsible.Root>
	);
}

/** The owner's explicit yes to giving an account to everyone in a place. */
function Share({
	label,
	onClose,
	one: { account, rules },
	places,
}: {
	readonly label: string;
	readonly onClose: () => void;
	readonly one: Connection;
	readonly places: readonly Place[] | undefined;
}) {
	const { t } = useMessages(messages);
	const host = useHost();
	const open = (places ?? []).filter(({ mayShare }) => mayShare);
	const [chosen, setChosen] = useState<Place>();
	const place = chosen ?? open[0];
	if (!place)
		return (
			<ConfirmSheet
				act={t("back")}
				danger={false}
				onClose={onClose}
				onConfirm={async () => {}}
				text={t("noPlaces")}
				title={t("shareTitle", label)}
			/>
		);
	return (
		<ConfirmSheet
			act={t("shareAct")}
			danger={false}
			onClose={onClose}
			onConfirm={(context) =>
				host.root(async (ctx) => {
					const at = await settled(atPlace(place, t("sharedName")), ctx as never);
					if (at.kind !== "shared") return;
					const { thing, workspace } = at;
					await (await ctx.get(Mine, {})).share({ account, workspace, thing, everyone: true }, ctx);
				}, context)
			}
			text={rules.send === "ask" ? `${t("shareText")} ${t("shareStopsSending")}` : t("shareText")}
			title={t("shareTitle", label)}
		>
			<PlaceChoice chosen={place} onChoose={setChosen} places={open} />
		</ConfirmSheet>
	);
}
