// What every page here is made of: a titled box of rows, a service's tile and words, and the way back.
import { Button, IconButton, Input } from "@earendil-works/elanor-react";
import { ArrowBackIcon, ErrorLine, OpenInNewIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { type Added, FEATURED, hostOf } from "../added.ts";
import { messages } from "../messages.ts";
import type { SignInProblemKey } from "../problems.ts";
import { type BuiltInId, builtIn, PROVIDER_TITLES, SERVICES, type ServiceId } from "../services.ts";
import { Logo } from "./logos.tsx";
import styles from "./styles.module.css";
import type { Connecting, Wanted } from "./use-connect.ts";

const LINES = { gmail: "gmailLine", drive: "driveLine" } as const satisfies Record<BuiltInId, string>;
const FEATURED_LINES = {
	Linear: "linearLine",
	Notion: "notionLine",
	Canva: "canvaLine",
	monday: "mondayLine",
} as const;

/** How a service is called, who signs people in, and its one line. */
export function useServiceWords() {
	const { t } = useMessages(messages);
	return (service: ServiceId, added?: Added) => {
		const known = builtIn(service);
		if (known) {
			const { provider, title } = SERVICES[known];
			return { title, by: PROVIDER_TITLES[provider], line: t(LINES[known]) };
		}
		const title = added?.title ?? "";
		const own = FEATURED.find(({ url }) => url === added?.url);
		return { title, by: title, line: own ? t(featuredLine(own.name)) : hostOf(added?.url ?? "") };
	};
}
export const featuredLine = (name: (typeof FEATURED)[number]["name"]) => FEATURED_LINES[name];

/** A service's logo, or its first letter: nobody's picture is loaded. */
export function Tile({
	large,
	name,
	service,
	url = "",
}: {
	readonly large?: boolean;
	readonly name: string;
	readonly service: ServiceId;
	/** An added service's server: its logo goes by that, not by its name. */
	readonly url?: string | undefined;
}) {
	return (
		<span aria-hidden="true" className={large ? `${styles.tile} ${styles.large}` : styles.tile}>
			<Logo host={hostOf(url)} otherwise={([...name.trim()][0] ?? "?").toUpperCase()} service={service} />
		</span>
	);
}

/** A heading, a quiet line beside it, and something at its end. */
export function Titled({
	children,
	end,
	icon,
	quiet,
	title,
}: {
	readonly children: ReactNode;
	readonly end?: ReactNode;
	readonly icon?: ReactNode;
	readonly quiet?: string;
	readonly title: string;
}) {
	return (
		<section aria-label={title} className={styles.section}>
			<div className={styles.head}>
				<h4>
					{icon}
					{title}
				</h4>
				{quiet ? <span className={styles.quiet}>{quiet}</span> : null}
				{end ? <span className={styles.end}>{end}</span> : null}
			</div>
			{children}
		</section>
	);
}

/**
 * Back to the page before. In a narrow page Pi's own arrow stands above, so there it is words, and nothing where the
 * page has a Cancel (`cancels`).
 */
export function Back({
	cancels = false,
	onBack,
	title,
}: {
	readonly cancels?: boolean;
	readonly onBack: () => void;
	readonly title?: string;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.back}>
			<span className={styles.arrow}>
				<IconButton aria-label={t("back")} density="default" hierarchy="tertiary" onClick={onBack}>
					<ArrowBackIcon />
				</IconButton>
			</span>
			{cancels ? null : (
				<button className={styles.up} onClick={onBack} type="button">
					{t("allConnections")}
				</button>
			)}
			{title ? <h4>{title}</h4> : null}
		</div>
	);
}

/** Problems another client solves. */
export const CLIENT_PROBLEMS: ReadonlySet<SignInProblemKey> = new Set(["wrongClient", "notAClient", "wrongType"]);

/** While a sign-in is out: the way back to the provider's page. When it didn't work: why. */
export function Progress({
	by,
	connecting,
	is,
	onAgain,
	onSetup,
}: {
	readonly by: string;
	readonly connecting: Connecting;
	/** Whether a sign-in is the one shown here. */
	readonly is: (wanted: Wanted) => boolean;
	/** Left out where another button here does it. */
	readonly onAgain?: (() => void) | undefined;
	readonly onSetup: () => void;
}) {
	const { t } = useMessages(messages);
	const { now, problem } = connecting;
	if (now && is(now)) return <Waiting by={by} connecting={connecting} url={now.url} />;
	if (!problem || !is(problem)) return null;
	return (
		<div className={styles.progress}>
			<ErrorLine text={t(problem.why)} />
			{CLIENT_PROBLEMS.has(problem.why) ? (
				<Button hierarchy="secondary" onClick={onSetup}>
					{t("newFile")}
				</Button>
			) : onAgain ? (
				<Button hierarchy="secondary" onClick={onAgain}>
					{t("retry")}
				</Button>
			) : null}
		</div>
	);
}

/** While the person is on the provider's page: the way back there, and a way out when that page can't come back. */
function Waiting({
	by,
	connecting,
	url,
}: {
	readonly by: string;
	readonly connecting: Connecting;
	readonly url: string | undefined;
}) {
	const { t } = useMessages(messages);
	const [pasting, setPasting] = useState(false);
	const [address, setAddress] = useState("");
	return (
		<div className={styles.progress}>
			<p aria-live="polite" className={styles.quiet}>
				{url ? t("waiting", by) : t("connecting")}{" "}
				{url ? (
					<a className={styles.link} href={url} rel="noopener noreferrer" target="_blank">
						{t("openAgain")} <OpenInNewIcon />
					</a>
				) : null}
			</p>
			{pasting ? (
				<form
					className={styles.paste}
					onSubmit={(event) => {
						event.preventDefault();
						connecting.paste(address);
					}}
				>
					<Input
						aria-label={t("pasteLabel")}
						autoComplete="off"
						onChange={(event) => setAddress(event.currentTarget.value)}
						placeholder={t("pasteLabel")}
						value={address}
					/>
					<Button disabled={address.trim() === ""} hierarchy="secondary" type="submit">
						{t("pasteSend")}
					</Button>
				</form>
			) : null}
			<div className={styles.inline}>
				<Button hierarchy="secondary" onClick={connecting.cancel}>
					{t("cancel")}
				</Button>
				{url && !pasting ? (
					<button className={styles.textButton} onClick={() => setPasting(true)} type="button">
						{t("noReturn")}
					</button>
				) : null}
			</div>
		</div>
	);
}
