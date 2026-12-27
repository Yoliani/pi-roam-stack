// The service's question with every answer it offers, each one press; afterwards the question and what was chosen.
// Adapted from howaboua-agent-stuff, MIT, (c) 2026 Igor Warzocha (THIRD-PARTY-NOTICES).
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { messages } from "../messages.ts";
import { visible } from "../pack.ts";
import { readQuestion, type ServiceQuestion, YES } from "../question.ts";
import { type ApprovalAnswer, type ApprovalInput, ApprovalRequest } from "../requests.ts";
import { builtIn, PROVIDER_TITLES, SERVICES, titleOf } from "../services.ts";
import { Whose } from "./consent-form.tsx";
import { COMPONENTS } from "./drawn.tsx";
import styles from "./styles.module.css";

type Props = RequestFormProps<ApprovalInput, ApprovalAnswer>;

function read(params: unknown): ServiceQuestion | undefined {
	try {
		return readQuestion(params);
	} catch {
		return undefined;
	}
}

export function QuestionDescription({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return t("questionFrom", titleOf(input.service, input.title));
}

/** More than a card should keep showing once it is answered. */
const isLong = (text: string) => text.length > 400 || text.split("\n").length > 8;

/**
 * The service's words. A mail's subject can be in it: a picture shows as its address, so nothing loads by itself, a link
 * says where it goes, and characters that hide or turn text around are in sight.
 */
function Message({ folds, text }: { readonly folds: boolean; readonly text: string }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const markdown = <Markdown components={COMPONENTS} text={visible(text)} />;
	if (!folds || !isLong(text)) return markdown;
	return (
		<div>
			<div className={open ? undefined : styles.folded}>{markdown}</div>
			<button aria-expanded={open} className={styles.textButton} onClick={() => setOpen(!open)} type="button">
				{t(open ? "showLess" : "showAll")}
			</button>
		</div>
	);
}

/** What was chosen, in the words its button had. */
function Chosen({ choice, question }: { readonly choice: string; readonly question: ServiceQuestion }) {
	const { t } = useMessages(messages);
	const { deny, more, once } = question;
	const label =
		choice === YES
			? t("allowOnce")
			: choice === deny?.value
				? t("deny")
				: [once, ...more].find((option) => option?.value === choice)?.label;
	return label === undefined ? null : <Text data-chosen="">{t("answered", visible(label))}</Text>;
}

/** Another person's choice: Pi hands a form its reader's own answer alone. */
function ChosenByOther({ question, request }: { readonly question: ServiceQuestion } & Pick<Props, "request">) {
	const outcome = useRequest(request).shown?.outcome;
	const result = outcome?.kind === "resolved" ? outcome.result : undefined;
	if (result === undefined || checkValue(ApprovalRequest.answer, result) !== undefined) return null;
	return <Chosen choice={(result as ApprovalAnswer).choice} question={question} />;
}

export function QuestionForm({ answer, canAnswer, decline, failed, input, mine, pending, request, status }: Props) {
	const { t } = useMessages(messages);
	const question = useMemo(() => read(input.params), [input.params]);
	const choose = (choice: string) => void answer({ choice });
	const deny = question?.deny;
	const known = builtIn(input.service);
	return (
		<Stack align="stretch" gap="small">
			{question && status === "resolved" ? (
				mine ? (
					<Chosen choice={mine.choice} question={question} />
				) : (
					<ChosenByOther question={question} request={request} />
				)
			) : null}
			<Whose input={input} />
			<div className={styles.asks}>
				{question ? (
					<Stack align="stretch" gap="small">
						{known ? (
							<span className={styles.quiet}>{t("theirs", PROVIDER_TITLES[SERVICES[known].provider])}</span>
						) : null}
						{question.message ? <Message folds={status !== "open"} text={question.message} /> : null}
						{question.title && question.title !== question.message ? (
							<Text>{visible(question.title)}</Text>
						) : null}
					</Stack>
				) : (
					<ErrorLine text={t("questionBroken")} />
				)}
			</div>
			{failed ? <ErrorLine text={t("answerFailed")} /> : null}
			{canAnswer ? (
				<div className={styles.answers}>
					<div className={styles.actions}>
						<Button
							disabled={pending}
							hierarchy="secondary"
							onClick={() => (deny ? choose(deny.value) : void decline())}
						>
							{t("deny")}
						</Button>
						{question?.once ? (
							<Button hierarchy="primary" onClick={() => choose(question.once?.value ?? "")} pending={pending}>
								{question.once.value === YES ? t("allowOnce") : visible(question.once.label)}
							</Button>
						) : null}
					</div>
					{question && question.more.length > 0 ? (
						<div className={styles.others}>
							{/* The service's own words, whole: they say how far a lasting yes goes. */}
							{question.more.map(({ label, value }) => (
								<Button disabled={pending} hierarchy="tertiary" key={value} onClick={() => choose(value)}>
									{visible(label)}
								</Button>
							))}
						</div>
					) : null}
				</div>
			) : null}
		</Stack>
	);
}
