// What a harness tells of itself, in a session's composer: a quiet line under the message box (its mode, the limits of the
// person's plan, its own plan, and what a message does while it works where it takes none), and its commands under "/".
// What it doesn't tell isn't there.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps, TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { HARNESSES } from "../harnesses.ts";
import { messages } from "../messages.ts";
import { ownModelIn } from "./contract.ts";
import { type Choice, type Command, HarnessNow, type Limit, type Now } from "./now.ts";
import { harnessOf, useProvider } from "./on-page.ts";
import styles from "./page.module.css";

const NOW = ["now"] as const;
const MODEL = ["model"] as const;
const AGENT = ["conversations"] as const;
/** The limits shown: the fullest ones. */
const LIMITS_SHOWN = 2;

/** What the harness that works in a conversation told; `undefined`: none works there, or it told nothing yet. */
function useNow(session: SessionId, conversation: ConversationKey): Now | undefined {
	const at = { session, conversation };
	const choice = useHeld(ConversationChoice, at, MODEL);
	const now = useHeld(HarnessNow, at, NOW);
	const provider = useProvider(session);
	if (choice.kind !== "ready" || now.kind !== "ready") return undefined;
	const harness = harnessOf(choice.held.data.model, provider);
	return harness !== undefined && now.held.data.now.harness === harness ? now.held.data.now : undefined;
}

export function NowLine({ where: { session, conversation } }: ComposerButtonProps) {
	return session === undefined || conversation === undefined ? null : (
		<InSession conversation={conversation} key={conversation} session={session} />
	);
}

function InSession({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const now = useNow(session, conversation);
	const agent = useSessionAgent(session, AGENT);
	const isBusy =
		agent.kind === "ready" &&
		agent.held.data.conversations.rows.find((row) => row.conversation === conversation)?.run.kind === "busy";
	const choice = useHeld(ConversationChoice, { session, conversation }, MODEL);
	const model = choice.kind === "ready" ? choice.held.data.model?.model : undefined;
	const isItself = model !== undefined && ownModelIn(model) === "";
	return now === undefined ? null : <Line isBusy={isBusy} isItself={isItself} now={now} />;
}

export function Line({
	now,
	isBusy,
	isItself,
}: {
	readonly now: Now;
	readonly isBusy: boolean;
	/** Its own default was chosen: it says which that is. */
	readonly isItself: boolean;
}) {
	const { t } = useMessages(messages);
	const wordsOf = ({ model, effort, speed }: Choice) =>
		[model, effort, speed === "" ? "" : t("speedIs", speed, speed)].filter((one) => one !== "").join(" · ");
	/** Only what isn't as chosen. */
	const elseOf = (is: Choice, asked: Choice, why: string) => {
		const speeds = [is, asked].map(({ speed }) => t("speedIs", speed, speed)) as [string, string];
		if (is.model === asked.model && (asked.effort === "" || is.effort === asked.effort))
			return t("runsAtSpeed", ...speeds, why);
		const parts = (one: Choice, speed: string) =>
			[one.model, one.effort, is.speed === asked.speed ? "" : speed].filter((part) => part !== "").join(" · ");
		return t("runsElse", parts(is, speeds[0]), parts(asked, speeds[1]), why);
	};
	if (now.harness === "") return null;
	const { title } = HARNESSES[now.harness];
	const done = now.plan.filter(({ state }) => state === "done").length;
	const isPlanned = now.plan.length > 0 && done < now.plan.length;
	const isLeftOut = isBusy && now.steers === "no";
	const { asked, runs: is } = now;
	const isElse = asked !== null;
	const itself = isItself && is.model !== "" ? t("runsWith", wordsOf(is)) : "";
	const runs = asked === null ? itself : elseOf(is, asked, now.why);
	if (now.mode === "" && now.limits.length === 0 && !isPlanned && !isLeftOut && runs === "") return null;
	return (
		<div className={styles.now} data-harness-now={now.harness}>
			{runs === "" ? null : (
				<span data-full={isElse ? "" : undefined} data-harness-runs={isElse ? "else" : ""}>
					{runs}
				</span>
			)}
			{now.mode === "" ? null : <span data-harness-mode="">{t("modeIs", now.mode)}</span>}
			{now.limits.slice(0, LIMITS_SHOWN).map((limit) => (
				<Used key={limit.name} limit={limit} />
			))}
			{isPlanned ? (
				<details data-harness-plan="">
					<summary>{t("planOf", done, now.plan.length)}</summary>
					<ol>
						{now.plan.map(({ text, state }, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a plan's steps have no ids, and it comes whole each time.
							<li data-state={state} key={at}>
								{text}
							</li>
						))}
					</ol>
				</details>
			) : null}
			{isLeftOut ? <span data-harness-no-steer="">{t("takesNoMessage", title)}</span> : null}
		</div>
	);
}

function Used({ limit: { name, used, resetsAt } }: { readonly limit: Limit }) {
	const { t } = useMessages(messages);
	const at = Date.parse(resetsAt);
	return (
		<span data-harness-limit="" data-full={used >= 80 ? "" : undefined}>
			{t("limitUsed", name, used)}
			{Number.isNaN(at) ? "" : ` · ${t("limitResets", at)}`}
		</span>
	);
}

/** The harness's own commands, at the start of a message to it. */
export function CommandsSource(props: TextSourceProps) {
	const { session, conversation } = props.where;
	return session === undefined || conversation === undefined ? (
		<Report {...props} commands={NONE} />
	) : (
		<CommandsOf {...props} conversation={conversation} session={session} />
	);
}

const NONE: readonly Command[] = [];

function CommandsOf(props: TextSourceProps & { readonly session: SessionId; readonly conversation: ConversationKey }) {
	return <Report {...props} commands={useNow(props.session, props.conversation)?.commands ?? NONE} />;
}

function Report({ query, report, commands }: TextSourceProps & { readonly commands: readonly Command[] }) {
	useEffect(() => {
		const items = commands.flatMap(({ name, about }) => {
			const score = rankLabel(query, name);
			return score === 0 ? [] : [{ key: name, label: name, hint: about, score, insert: `/${name} ` }];
		});
		report({ query, items, done: true });
	}, [query, report, commands]);
	return null;
}
