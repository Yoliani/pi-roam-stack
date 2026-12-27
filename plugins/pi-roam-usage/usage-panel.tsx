// Every agent's limits: its logo, name and plan, then a bar per limit with what is left and when it starts over.

import { Meter } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { AgentId, AgentUsage, LimitWindow } from "./contract.ts";
import { leftOf, spanOf, toneOf } from "./limits.ts";
import { logoUrl } from "./logos.ts";
import { messages } from "./messages.ts";
import styles from "./usage.module.css";
import type { Reading } from "./use-usage.ts";

const useT = () => useMessages(messages).t;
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

function timeText(t: T, ms: number): string {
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

/** `shown`: the agent the ring shows. */
export function UsagePanel({
	usage: { agents, now },
	shown: ring,
}: {
	readonly usage: Reading;
	readonly shown?: AgentId;
}) {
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
					<h3 className={styles.name}>
						<AgentLogo agent={unread} />
						{AGENT_NAMES[unread]}
					</h3>
					<p className={styles.note}>{t("reading")}</p>
				</section>
			)}
			{shown.map((usage) => (
				<Agent key={usage.agent} now={now} usage={usage} />
			))}
		</div>
	);
}

function Agent({ usage, now }: { readonly usage: AgentUsage; readonly now: number }) {
	const t = useT();
	const { agent, plan, windows } = usage;
	const note = noteOf(t, usage, now);
	return (
		<section aria-label={AGENT_NAMES[agent]} className={styles.agent} data-usage-agent={agent}>
			<h3 className={styles.name}>
				<AgentLogo agent={agent} />
				{AGENT_NAMES[agent]}
				{plan === undefined ? null : <span className={styles.plan}>{plan}</span>}
			</h3>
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
	const { resetsAt } = window;
	return (
		<Meter.Root
			className={styles.limit}
			data-usage-limit={window.id}
			getAriaValueText={() => t("left", left)}
			semantic={toneOf(window)}
			value={left}
		>
			<Meter.Label className={styles.label}>{limitName(t, window)}</Meter.Label>
			<span className={styles.left}>{t("left", left)}</span>
			<Meter.Track className={styles.track}>
				<Meter.Indicator />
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
