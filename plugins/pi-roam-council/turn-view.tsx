// One question with all that came of it: the outcome on top, and below it what each member said, round by round.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Chip, Heading, SegmentedControl, SkeletonText, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import { type ReactNode, useState } from "react";
import { type Answer, letterOf, type Outcome, type Turn } from "./contract.ts";
import styles from "./council.module.css";
import { Face } from "./face.tsx";
import { messages } from "./messages.ts";
import { againOf, callsLeft, isOut, spentIn } from "./turn.ts";

/** What a reader who may ask can do with a question. */
export type Acts = {
	readonly stop: () => void;
	readonly resume: (member?: number) => void;
	readonly pending: boolean;
};

/** Text a model wrote. A picture is a link to it: the page loads nothing an answer names. */
const Said = ({ text }: { readonly text: string }) => (
	<div className={styles.said}>
		<Markdown breaks components={imageLinks} text={text} />
	</div>
);

export function TurnView({ turn, acts }: { readonly turn: Turn; readonly acts: Acts | undefined }) {
	const { t } = useMessages(messages);
	const { cost, unpriced } = spentIn(turn);
	return (
		<article className={styles.turn} data-council-turn={turn.turn} data-state={turn.state}>
			<header className={styles.asked}>
				<Heading level={2} size={5}>
					<span className={styles.question}>{turn.question}</span>
				</Heading>
				{turn.material === "" ? null : (
					<details className={styles.material}>
						<summary>{t("material")}</summary>
						<div className={styles.plain}>{turn.material}</div>
					</details>
				)}
				{turn.byAgent ? <Text className={styles.quiet}>{t("byAgent")}</Text> : null}
			</header>
			<Standing acts={acts} turn={turn} />
			{turn.outcome?.state === "done" ? <OutcomeView outcome={turn.outcome} turn={turn} /> : null}
			<Members acts={acts} turn={turn} />
			{turn.state === "running" || turn.answers.length === 0 ? null : (
				<Text className={styles.quiet} data-council-spent="">
					{t("spent", cost, Number(unpriced))}
				</Text>
			)}
		</article>
	);
}

/** How far it is while it runs, or why it ended without an outcome, with what can be done. */
function Standing({ turn, acts }: { readonly turn: Turn; readonly acts: Acts | undefined }) {
	const { t } = useMessages(messages);
	if (turn.state === "done") return null;
	if (turn.state === "running") {
		const round = Math.max(0, ...turn.answers.map((answer) => answer.round));
		const inRound = turn.answers.filter((answer) => answer.round === round);
		const done = inRound.filter(({ state }) => state !== "asking").length;
		const words =
			turn.outcome !== null
				? t("summingUp")
				: round === 0
					? t("opening")
					: t("inRound", round, turn.rounds, done, inRound.length);
		return (
			<div className={styles.standing} data-council-standing="running">
				<span aria-hidden="true" className={styles.pulse} />
				<Text aria-live="polite" className={styles.standingWords}>
					{words}
				</Text>
				{acts === undefined ? null : (
					<Button data-council-stop="" hierarchy="secondary" onClick={acts.stop} pending={acts.pending}>
						{t("stop")}
					</Button>
				)}
			</div>
		);
	}
	const detail = turn.detail === "" ? (turn.outcome?.detail ?? "") : turn.detail;
	return (
		<div className={styles.standing} data-council-standing={turn.state}>
			<div className={styles.standingWords}>
				<Text>{turn.state === "failed" ? t("failed", turn.why) : t(turn.state)}</Text>
				{detail === "" ? null : <Text className={styles.quiet}>{detail}</Text>}
			</div>
			{acts === undefined ? null : (
				<Button data-council-resume="" hierarchy="secondary" onClick={() => acts.resume()} pending={acts.pending}>
					{t("goOn", callsLeft(againOf(turn)))}
				</Button>
			)}
		</div>
	);
}

function OutcomeView({ turn, outcome }: { readonly turn: Turn; readonly outcome: Outcome }) {
	const { t } = useMessages(messages);
	const part = (name: "agreed" | "disputed", none: string): ReactNode => (
		<section className={styles.part} data-council-part={name} data-none={outcome[name] === "" ? "" : undefined}>
			<Heading level={4} size={6}>
				{t(name)}
			</Heading>
			{outcome[name] === "" ? <Text className={styles.quiet}>{none}</Text> : <Said text={outcome[name]} />}
		</section>
	);
	return (
		<section aria-label={t("outcome")} className={styles.outcome} data-council-outcome="">
			<div className={styles.outcomeHead}>
				<Heading level={3} size={6}>
					{t("outcome")}
				</Heading>
				<span className={styles.quiet}>{t("by", turn.chair.name)}</span>
			</div>
			<div className={styles.answer}>
				<Said text={outcome.answer} />
			</div>
			<div className={styles.parts}>
				{part("agreed", t("noAgreed"))}
				{part("disputed", t("noDisputed"))}
			</div>
			{outcome.settle === "" ? null : (
				<section className={styles.part} data-council-part="settle">
					<Heading level={4} size={6}>
						{t("settle")}
					</Heading>
					<Said text={outcome.settle} />
				</section>
			)}
			{outcome.cut ? <Text className={styles.quiet}>{t("cut")}</Text> : null}
		</section>
	);
}

function Members({ turn, acts }: { readonly turn: Turn; readonly acts: Acts | undefined }) {
	const { t } = useMessages(messages);
	const [picked, setPicked] = useState<number>();
	const [isRead, setRead] = useState(false);
	const newest = Math.max(1, ...turn.answers.map(({ round }) => round));
	const round = Math.min(picked ?? newest, newest);
	return (
		<section aria-label={t("members")} className={styles.members}>
			<div className={styles.membersHead}>
				{newest === 1 ? (
					<span className={styles.quiet}>{t("roundAt", 1)}</span>
				) : (
					<SegmentedControl.Root
						aria-label={t("round")}
						density="compact"
						onValueChange={([next]) => next !== undefined && setPicked(Number(next))}
						value={[String(round)]}
					>
						{Array.from({ length: newest }, (_, at) => (
							<SegmentedControl.Item key={String(at + 1)} value={String(at + 1)}>
								{t("roundAt", at + 1)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				)}
				{turn.answers.some(({ position }) => position !== "") ? (
					<Button
						aria-expanded={isRead}
						data-council-reasons=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setRead(!isRead)}
					>
						{t(isRead ? "foldThem" : "readThem")}
					</Button>
				) : null}
			</div>
			<ul className={styles.cards}>
				{turn.members.map((_, member) => (
					<MemberCard
						acts={acts}
						answer={
							turn.answers.find((each) => each.member === member && each.round === round) ??
							// Who is missing is missing in every round after.
							turn.answers.find(
								(each) => each.member === member && each.state === "failed" && each.round < round,
							)
						}
						isRead={isRead}
						// Its number is what a member is known by; the list never changes.
						key={letterOf(member)}
						member={member}
						turn={turn}
					/>
				))}
			</ul>
		</section>
	);
}

function MemberCard({
	turn,
	member,
	answer,
	isRead,
	acts,
}: {
	readonly turn: Turn;
	readonly member: number;
	readonly answer: Answer | undefined;
	readonly isRead: boolean;
	readonly acts: Acts | undefined;
}) {
	const { t } = useMessages(messages);
	const { name, provider, kind, role } = turn.members[member]!;
	return (
		<li className={styles.card} data-council-member={letterOf(member)} data-state={answer?.state ?? "none"}>
			<div className={styles.cardHead}>
				<Face member={member} />
				<div className={styles.who}>
					<span className={styles.model}>{name}</span>
					<span className={styles.provider}>
						<ProviderMark kind={kind} name={provider} size="0.875rem" />
						{provider}
					</span>
				</div>
				{answer?.change === "yes" || answer?.change === "partly" ? (
					<Chip.Root data-council-changed={answer.change} semantic="warning" variant="soft">
						<Chip.Label>{t("changed", answer.change)}</Chip.Label>
					</Chip.Root>
				) : null}
			</div>
			{role === "" ? null : <Text className={styles.quiet}>{role}</Text>}
			<Body acts={acts} answer={answer} isRead={isRead} member={member} turn={turn} />
		</li>
	);
}

function Body({ turn, member, answer, isRead, acts }: Parameters<typeof MemberCard>[0]) {
	const { t } = useMessages(messages);
	if (answer === undefined)
		return turn.state === "running" && turn.answers.length === 0 ? (
			<SkeletonText lines={3} />
		) : (
			<Text className={styles.quiet}>{t("notAsked")}</Text>
		);
	switch (answer.state) {
		case "asking":
			return (
				<>
					<Text className={styles.quiet}>{t("answering")}</Text>
					<SkeletonText lines={3} />
				</>
			);
		case "failed": {
			const left = callsLeft(againOf(turn, member));
			return (
				<>
					<Text className={styles.missing}>{`${t("noAnswer")}. ${t("missing", answer.why)}`}</Text>
					{answer.detail === "" ? null : <Text className={styles.quiet}>{answer.detail}</Text>}
					{acts === undefined || turn.state === "running" || !isOut(turn, member) ? null : (
						<div className={styles.again}>
							<Button
								data-council-again={letterOf(member)}
								density="compact"
								hierarchy="secondary"
								onClick={() => acts.resume(member)}
								pending={acts.pending}
							>
								{t("askAgain")}
							</Button>
							<Text className={styles.quiet}>{t("askAgainHint", left)}</Text>
						</div>
					)}
				</>
			);
		}
		case "done": {
			const { position, reason, change, text, cut } = answer;
			return (
				<>
					{position === "" ? null : <p className={styles.position}>{position}</p>}
					{reason === "" || change === "no" ? null : <Text className={styles.reason}>{reason}</Text>}
					{isRead || position === "" ? <Said text={text} /> : null}
					{cut && (isRead || position === "") ? <Text className={styles.quiet}>{t("cut")}</Text> : null}
				</>
			);
		}
	}
}
