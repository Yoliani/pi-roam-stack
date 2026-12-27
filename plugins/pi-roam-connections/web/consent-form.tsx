// Pi's own question where a rule says ask: what the call does, everything it passes on, and yes or no.
import { Button, Collapsible, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, ExpandMoreIcon, type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Mail } from "../mail.ts";
import { messages } from "../messages.ts";
import { spoken, visible } from "../pack.ts";
import type { ConsentAnswer, ConsentInput } from "../requests.ts";
import { kindOf, titleOf } from "../services.ts";
import { useWords } from "./drawn.tsx";
import { Exact, Fields, nameOf, thingsIn } from "./given.tsx";
import { Logo } from "./logos.tsx";
import { ownCard } from "./own-cards.ts";
import styles from "./styles.module.css";

const isLong = (text: string) => text.length > 600 || text.split("\n").length > 12;

type Props = RequestFormProps<ConsentInput, ConsentAnswer>;

/** The card's one heading: what the call does. */
export function ConsentDescription({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	const words = useWords();
	const { card, host, mail, service, tool } = input;
	if (mail) return t("mailAsk");
	if (!card && !host)
		return t(kindOf(service, tool) === "draft" ? "askDraft" : service === "gmail" ? "askRead" : "askReadFiles");
	const title = titleOf(service, input.title);
	const what = card ? words(card.heading) : visible(spoken(tool));
	// A service's own words never stand there as if they were Pi's.
	return what.toLowerCase().includes(title.toLowerCase()) ? what : `${title}: ${what}`;
}

export function ConsentForm({ answer, canAnswer, decline, failed, input, pending, status }: Props) {
	const { t } = useMessages(messages);
	const { account, arguments: given, card, line, mail, service, tool } = input;
	const yes = mail ? "send" : "allowOnce";
	const send = () =>
		void answer({
			yes: {
				service,
				tool,
				arguments: given,
				line,
				...(account === undefined ? {} : { account }),
				...(mail ? { mail } : {}),
				...(card ? { card } : {}),
			},
		});
	// Over: one line, and all of it again on a press. A mail stays as it was.
	if (status !== undefined && status !== "open" && !canAnswer && !mail) return <Over input={input} status={status} />;
	const buttons = canAnswer ? (
		<>
			<Button disabled={pending} hierarchy="secondary" onClick={() => void decline()}>
				{t(mail ? "dontSend" : "deny")}
			</Button>
			<Button hierarchy="primary" onClick={send} pending={pending}>
				{t(yes)}
			</Button>
		</>
	) : null;
	return (
		<Stack align="stretch" gap="small">
			{/* The one yes there is: a no is a decline, which Pi names itself. */}
			{status === "resolved" ? <Text data-chosen="">{t("answered", t(yes))}</Text> : null}
			<Call input={input} />
			{/* A long mail ends far from its recipients: they stand by the buttons again. */}
			{mail && canAnswer && isLong(mail.text) ? (
				<p className={styles.goesTo}>{t("mailGoesTo", [...mail.to, ...mail.cc, ...mail.bcc].join(", "))}</p>
			) : null}
			{failed ? <ErrorLine text={t("answerFailed")} /> : null}
			{mail ? <div className={styles.actions}>{buttons}</div> : <Exact call={input}>{buttons}</Exact>}
		</Stack>
	);
}

/** Who it goes to: the service, the account where that says more, and the server it really is. */
export function Whose({
	input,
}: {
	readonly input: Pick<ConsentInput, "account" | "card" | "host" | "service" | "title">;
}) {
	const { account, card, service } = input;
	const host = card?.host ?? input.host ?? "";
	const title = titleOf(service, input.title);
	return (
		<div className={styles.whose}>
			<span className={styles.logo}>
				<Logo host={host} service={service} />
			</span>
			<span className={styles.quiet}>
				{[title, account === title ? "" : (account ?? ""), host].filter(Boolean).map(visible).join(" · ")}
			</span>
		</div>
	);
}

function Call({ input }: { readonly input: ConsentInput }) {
	const words = useWords();
	const { account, arguments: given, card, mail } = input;
	return (
		<>
			<Whose input={input} />
			{mail ? <WholeMail account={account} mail={mail} /> : null}
			{!mail && Object.keys(given).length > 0 ? (
				<Fields card={card ?? ownCard(input.service)} value={given} />
			) : null}
			{!mail && card?.facts ? (
				<p className={styles.quiet} data-facts="">
					{card.facts.map(words).join(" · ")}
				</p>
			) : null}
		</>
	);
}

function Over({ input, status }: { readonly input: ConsentInput; readonly status: Props["status"] }) {
	const { t } = useMessages(messages);
	const words = useWords();
	const { arguments: given, card, service } = input;
	const things = thingsIn(given);
	const [first] = things;
	const names = card ?? ownCard(service);
	const about = nameOf(given, names, words) || nameOf(first, names, words);
	return (
		<Collapsible.Root>
			<Collapsible.Trigger className={styles.overRow}>
				<span className={styles.logo}>
					<Logo host={card?.host ?? input.host} service={service} />
				</span>
				<span className={styles.overWords}>
					{things.length > 1 && about ? t("andMore", about, things.length - 1) : about || t("details")}
					{status === "resolved" ? (
						<span className={styles.quiet}>{` · ${t("answered", t("allowOnce"))}`}</span>
					) : null}
				</span>
				<ExpandMoreIcon />
			</Collapsible.Trigger>
			<Collapsible.Panel className={styles.overOpen}>
				<Stack align="stretch" gap="small">
					<Call input={input} />
					<Exact call={input} />
				</Stack>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** Everything that goes out, as plain text. Nothing folds or scrolls away, neither before the answer nor after it. */
function WholeMail({ account, mail }: { readonly account: string | undefined; readonly mail: Mail }) {
	const { t } = useMessages(messages);
	const { attachments, bcc, cc, from, plain, reply, subject, text, to } = mail;
	const rows: readonly (readonly [
		"mailFrom" | "mailTo" | "mailCc" | "mailBcc" | "mailSubject" | "mailFiles",
		readonly string[],
	])[] = [
		...(from === account ? [] : [["mailFrom", [from]] as const]),
		["mailTo", to],
		["mailCc", cc],
		["mailBcc", bcc],
		["mailSubject", subject === "" ? [] : [subject]],
		["mailFiles", attachments],
	];
	const none = rows.filter(([, all]) => all.length === 0).map(([name]) => t(name));
	return (
		<>
			<dl className={styles.fields}>
				{rows
					.filter(([, all]) => all.length > 0)
					.map(([name, all]) => (
						<div key={name}>
							<dt>{t(name)}</dt>
							<dd className={name === "mailSubject" ? styles.main : styles.several}>
								{all.map((one, at) => (
									<span key={`${at} ${one}`}>{one}</span>
								))}
							</dd>
						</div>
					))}
			</dl>
			{none.length > 0 ? <span className={styles.quiet}>{t("mailNone", none.join(", "))}</span> : null}
			{reply ? <span className={styles.quiet}>{t("mailReply")}</span> : null}
			<section aria-label={t("mailText")} className={styles.mailText}>
				{text}
			</section>
			{plain === undefined ? null : (
				<>
					<span className={styles.quiet}>{t("mailPlain")}</span>
					<section aria-label={t("mailPlain")} className={styles.mailText}>
						{plain}
					</section>
				</>
			)}
		</>
	);
}
