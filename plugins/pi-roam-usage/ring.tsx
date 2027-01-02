// The ring: what is left of the limit of the chosen agent that runs out first, its logo in the middle and the percent
// beside it. A dot says that another agent is nearly out.

import { Tooltip } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ButtonHTMLAttributes, Ref } from "react";
import type { AgentId } from "./contract.ts";
import { leftOf, nearlyOut, tightest, toneOf } from "./limits.ts";
import { messages } from "./messages.ts";
import styles from "./usage.module.css";
import { AGENT_NAMES, AgentLogo, limitName } from "./usage-panel.tsx";
import type { Reading } from "./use-usage.ts";

export function UsageRing({
	usage,
	agent,
	side,
	compact = false,
	ref,
	...button
}: {
	readonly usage: Reading;
	readonly agent: AgentId;
	/** Where its tooltip has room. */
	readonly side: "top" | "inline-end";
	/** The collapsed sidebar, which has room for the ring alone. */
	readonly compact?: boolean;
	readonly ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
	const { t } = useMessages(messages);
	const shown = tightest(
		usage.agents.filter((each) => each.agent === agent),
		usage.now,
	)?.window;
	const others = nearlyOut(usage.agents, agent, usage.now);
	const label = [
		shown === undefined
			? t("openUnknown", AGENT_NAMES[agent])
			: t("openWith", AGENT_NAMES[agent], limitName(t, shown), leftOf(shown)),
		...others.map((other) => t("nearlyOut", AGENT_NAMES[other.usage.agent], leftOf(other.window))),
	].join(". ");
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<button
						{...button}
						aria-label={label}
						className={styles.ringButton}
						data-compact={compact || undefined}
						data-tone={shown === undefined ? "unknown" : toneOf(shown)}
						data-usage-ring={agent}
						ref={ref}
						type="button"
					/>
				}
			>
				<span className={styles.ring}>
					<svg aria-hidden="true" viewBox="0 0 24 24">
						<circle className={styles.ringTrack} cx="12" cy="12" r="10.75" />
						{shown === undefined || leftOf(shown) === 0 ? null : (
							<circle
								className={styles.ringLeft}
								cx="12"
								cy="12"
								data-usage-left={leftOf(shown)}
								pathLength="100"
								r="10.75"
								strokeDasharray={`${leftOf(shown)} 100`}
							/>
						)}
					</svg>
					<AgentLogo agent={agent} />
					{others.length === 0 ? null : <span className={styles.ringDot} data-usage-other="" />}
				</span>
				{shown === undefined || compact ? null : `${leftOf(shown)}%`}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side={side}>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
