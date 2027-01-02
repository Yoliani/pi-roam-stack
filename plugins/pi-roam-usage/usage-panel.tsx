// Every agent's limits: its logo, name, plan and whether it is on the ring, then a bar per limit with what is left and
// when it starts over.

import { Meter } from "@earendil-works/elanor-react";
import { CheckIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import type { AgentId, AgentUsage, LimitWindow } from "./contract.ts";
import { leftOf, spanOf, toneOf } from "./limits.ts";
import { logoUrl } from "./logos.ts";
import { messages } from "./messages.ts";
import styles from "./usage.module.css";
import type { Reading } from "./use-usage.ts";

export const useT = () => useMessages(messages).t;
type T = ReturnType<typeof useT>;

export const AGENT_NAMES: Readonly<Record<AgentId, string>> = {
	claude: "Claude Code",
	codex: "Codex",
	antigravity: "Antigravity",
};

/** What signs each agent's CLI in. */
const SIGN_IN: Readonly<Record<AgentId, string>> = {
	claude: "claude auth login",
	codex: "codex login",
	antigravity: "agy",
};

export function AgentLogo({ agent }: { readonly agent: AgentId }) {
	return <img alt="" className={styles.logo} data-usage-logo={agent} src={logoUrl(agent)} />;
}

/** A limit's name: how long it runs and, where it counts only some models, which. */
export function limitName(t: T, { kind, scope }: LimitWindow): string {
	if (kind === "other") return scope ?? "";
	return scope === undefined ? t(kind) : t("scoped", scope, t(kind));
}

export function timeText(t: T, ms: number): string {
	const { days, hours, minutes } = spanOf(ms);
	return days > 0 ? t("days", days, hours) : hours > 0 ? t("hours", hours, minutes) : t("minutes", minutes);
}

/** The day and the time, as the browser writes them. */
const momentText = (at: number): string =>
	new Date(at).toLocaleString([], {
		weekday: "short",
		day: "numeric",
		month: "short",
		hour: "numeric",
		minute: "2-digit",
	});

type Ring = {
	/** The agent the ring shows. */
	readonly shown?: AgentId;
	/** Puts another one there; none: no choice is offered. */
	readonly onShow?: (agent: AgentId) => void;
};

export function UsagePanel({ usage: { agents, now }, shown: ring, onShow }: { readonly usage: Reading } & Ring) {
	const t = useT();
	const installed = agents.filter(({ problem }) => problem?.kind !== "not-installed");
	if (installed.length === 0) {
		return <p className={styles.note}>{t(agents.length === 0 ? "reading" : "noneInstalled")}</p>;
	}
	// An agent the machine doesn't have says nothing, unless the ring stands empty for it.
	const shown = agents.filter(({ agent, problem }) => agent === ring || problem?.kind !== "not-installed");
	const unread = ring !== undefined && !agents.some(({ agent }) => agent === ring) ? ring : undefined;
	return (
		<div className={styles.agents}>
			{unread === undefined ? null : (
				<section aria-label={AGENT_NAMES[unread]} className={styles.agent} data-usage-agent={unread}>
					<Heading agent={unread} onShow={onShow} shown={ring} />
					<p className={styles.note}>{t("reading")}</p>
				</section>
			)}
			{shown.map((usage) => (
				<Agent key={usage.agent} now={now} onShow={onShow} shown={ring} usage={usage} />
			))}
		</div>
	);
}

function Heading({
	agent,
	plan,
	shown,
	onShow,
}: { readonly agent: AgentId; readonly plan?: string | undefined } & Ring) {
	const t = useT();
	const on = agent === shown;
	return (
		<div className={styles.who}>
			<h3 className={styles.name}>
				<AgentLogo agent={agent} />
				{AGENT_NAMES[agent]}
				{plan === undefined ? null : <span className={styles.plan}>{plan}</span>}
			</h3>
			{onShow === undefined ? null : (
				<button
					aria-label={on ? t("onRingOf", AGENT_NAMES[agent]) : t("putOnRingOf", AGENT_NAMES[agent])}
					aria-pressed={on}
					className={styles.pick}
					data-usage-show={agent}
					onClick={on ? undefined : () => onShow(agent)}
					type="button"
				>
					{on ? <CheckIcon aria-hidden="true" /> : null}
					{t(on ? "onRing" : "putOnRing")}
				</button>
			)}
		</div>
	);
}

function Agent({ usage, now, shown, onShow }: { readonly usage: AgentUsage; readonly now: number } & Ring) {
	const t = useT();
	const { agent, plan, windows } = usage;
	const note = noteOf(t, usage, now);
	return (
		<section aria-label={AGENT_NAMES[agent]} className={styles.agent} data-usage-agent={agent}>
			<Heading agent={agent} onShow={onShow} plan={plan} shown={shown} />
			{windows.map((window) => (
				<Limit key={window.id} now={now} window={window} />
			))}
			{note === undefined ? null : <p className={styles.note}>{note}</p>}
		</section>
	);
}

function Limit({ window, now }: { readonly window: LimitWindow; readonly now: number }) {
	const t = useT();
	const left = leftOf(window);
	const tone = toneOf(window);
	const { resetsAt } = window;
	return (
		<Meter.Root
			className={styles.limit}
			data-tone={tone}
			data-usage-limit={window.id}
			getAriaValueText={() => t("left", left)}
			semantic={tone}
			value={left}
		>
			<Meter.Label className={styles.label}>{limitName(t, window)}</Meter.Label>
			<span className={styles.left}>
				{/* Nearly out: Pi's sign of a stop. The words say the amount. */}
				{tone === "negative" ? (
					<span aria-hidden="true" className={styles.stop}>
						<SessionMark status="failed" />
					</span>
				) : null}
				{t("left", left)}
			</span>
			<Meter.Track className={styles.track}>
				<Meter.Indicator className={styles.fill} />
			</Meter.Track>
			<span
				className={styles.reset}
				title={resetsAt === undefined || window.used === 0 ? undefined : momentText(resetsAt)}
			>
				{/* A limit not touched has nothing to get back. */}
				{resetsAt === undefined || window.used === 0
					? null
					: resetsAt <= now
						? t("resetsNow")
						: t("resetsIn", timeText(t, resetsAt - now))}
			</span>
		</Meter.Root>
	);
}

/** What to say of an agent beside its limits: why there are none, or that they are old. */
function noteOf(t: T, { agent, problem, windows, readAt }: AgentUsage, now: number): string | undefined {
	switch (problem?.kind) {
		case undefined:
			return windows.length === 0 ? t("noLimitsNow") : undefined;
		case "not-installed":
			return t("notInstalled");
		case "signed-out":
			return t("signedOut", SIGN_IN[agent]);
		case "no-limits":
			return t("noLimits");
		case "outdated":
			return t("outdated");
		default:
			if (windows.length > 0 && readAt !== undefined) return t("failedSince", timeText(t, now - readAt));
			return [t("failed"), problem?.detail].filter(Boolean).join(" ");
	}
}
