// The button in the title bar of every page: the agent whose limit runs out first and what is left of it. A press shows
// every agent's limits: a popover on a desktop, a sheet on a phone.

import { Button, IconButton, Popover } from "@earendil-works/elanor-react";
import {
	MonitoringIcon,
	RefreshIcon,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type ButtonHTMLAttributes, type Ref, useEffect } from "react";
import { leftOf, tightest, toneOf } from "./limits.ts";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";
import styles from "./usage.module.css";
import { AGENT_NAMES, AgentLogo, limitName, UsagePanel } from "./usage-panel.tsx";
import { type Reading, useUsage } from "./use-usage.ts";

/** Nothing for a reader who is not the owner. */
export function UsageItem() {
	const usage = useUsage();
	const narrow = useNarrowViewport();
	if (usage === undefined) return null;
	return (
		<TitleBarItem id={usagePlugin.id("button")}>
			{narrow ? <UsageSheet usage={usage} /> : <UsagePopover usage={usage} />}
		</TitleBarItem>
	);
}

function UsagePopover({ usage }: { readonly usage: Reading }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	useReadWhileOpen(popup.open, usage);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={<UsageSummary usage={usage} />} />
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup aria-label={t("title")} className={styles.popup} data-usage-panel="">
						<div className={styles.head}>
							<Popover.Title>{t("title")}</Popover.Title>
							<Refresh usage={usage} />
						</div>
						<UsagePanel usage={usage} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function UsageSheet({ usage }: { readonly usage: Reading }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const open = sheet.isOpen("usage");
	useReadWhileOpen(open, usage);
	return (
		<>
			<UsageSummary onClick={() => sheet.open("usage")} usage={usage} />
			{open ? (
				<SheetFrame onClose={sheet.close} title={t("title")}>
					<div data-usage-panel="">
						<UsagePanel usage={usage} />
						<Button
							className={styles.refresh}
							data-usage-refresh=""
							disabled={usage.pending.size > 0}
							focusableWhenDisabled
							hierarchy="secondary"
							onClick={() => usage.read(0)}
						>
							{t("refresh")}
						</Button>
					</div>
				</SheetFrame>
			) : null}
		</>
	);
}

/** Reads again as the panel opens, and each minute while it stays open. */
function useReadWhileOpen(open: boolean, { read }: Reading) {
	useEffect(() => {
		if (!open) return;
		read(MINUTE_MS);
		const timer = setInterval(() => read(MINUTE_MS), MINUTE_MS);
		return () => clearInterval(timer);
	}, [open, read]);
}

const MINUTE_MS = 60_000;

function Refresh({ usage }: { readonly usage: Reading }) {
	const { t } = useMessages(messages);
	return (
		<IconButton
			aria-label={t("refresh")}
			data-usage-refresh=""
			disabled={usage.pending.size > 0}
			// A press by key keeps its place while the read runs.
			focusableWhenDisabled
			hierarchy="tertiary"
			onClick={() => usage.read(0)}
			title={t("refresh")}
		>
			<RefreshIcon />
		</IconButton>
	);
}

/** The button itself: the first limit to run out, or a gauge while none is known. */
export function UsageSummary({
	usage,
	ref,
	...button
}: { readonly usage: Reading; readonly ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
	const { t } = useMessages(messages);
	const first = tightest(usage.agents, usage.now);
	const label =
		first === undefined
			? t("open")
			: t("openWith", AGENT_NAMES[first.usage.agent], limitName(t, first.window), leftOf(first.window));
	return (
		<button
			{...button}
			aria-label={label}
			className={styles.button}
			data-tone={first === undefined ? "neutral" : toneOf(first.window)}
			data-usage-button=""
			ref={ref}
			title={label}
			type="button"
		>
			{first === undefined ? (
				<MonitoringIcon />
			) : (
				<>
					<AgentLogo agent={first.usage.agent} />
					<span>{t("left", leftOf(first.window))}</span>
				</>
			)}
		</button>
	);
}
