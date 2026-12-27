// The way to the limits: the ring in the sidebar's foot, or, where no foot has it, a button in the title bar with the agent
// whose limit runs out first. A press on either shows every agent's limits: a popover on a desktop, a sheet on a phone.

import { Button, IconButton, Popover } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	MonitoringIcon,
	RefreshIcon,
	SheetFrame,
	useAction,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import type { RailFootFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type ButtonHTMLAttributes,
	type ComponentProps,
	cloneElement,
	type ReactElement,
	type Ref,
	useEffect,
	useId,
	useState,
} from "react";
import { AGENTS } from "./contract.ts";
import { useFootShown } from "./foot.tsx";
import { leftOf, tightest, toneOf } from "./limits.ts";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";
import { ShownAgent } from "./preferences.ts";
import { UsageRing } from "./ring.tsx";
import styles from "./usage.module.css";
import { AGENT_NAMES, AgentLogo, limitName, UsagePanel } from "./usage-panel.tsx";
import { type Reading, useUsage } from "./use-usage.ts";

/** How long a page may take to draw its sidebar before the title bar has the button, in ms. */
const SETTLES_MS = 400;

/** The title bar's button, while no sidebar's foot has the ring. */
export function UsageItem() {
	const inFoot = useFootShown();
	const [settled, setSettled] = useState(false);
	useEffect(() => {
		if (inFoot) return setSettled(false);
		const timer = setTimeout(() => setSettled(true), SETTLES_MS);
		return () => clearTimeout(timer);
	}, [inFoot]);
	return settled && !inFoot ? <InTitleBar /> : null;
}

/** Nothing for a reader who is not the owner. */
function InTitleBar() {
	const usage = useUsage();
	if (usage === undefined) return null;
	return (
		<TitleBarItem id={usagePlugin.id("button")}>
			<Opens align="end" side="bottom" usage={usage}>
				<UsageSummary usage={usage} />
			</Opens>
		</TitleBarItem>
	);
}

/** The ring in the sidebar's foot; nothing for a reader who is not the owner. */
export function UsageInFoot({ frame }: { readonly frame: RailFootFrame }) {
	const usage = useUsage();
	const [agent] = usePreference(ShownAgent);
	if (usage === undefined) return null;
	const collapsed = frame.kind === "sidebar" && frame.collapsed;
	return (
		<Opens align={collapsed ? "end" : "start"} side={collapsed ? "inline-end" : "top"} usage={usage}>
			<UsageRing agent={agent} side={collapsed ? "inline-end" : "top"} usage={usage} />
		</Opens>
	);
}

type OpensProps = Pick<ComponentProps<typeof Popover.Positioner>, "align" | "side"> & {
	readonly usage: Reading;
	/** The button. */
	readonly children: ReactElement<{ onClick?: () => void }>;
};

function Opens(props: OpensProps) {
	return useNarrowViewport() ? <UsageSheet {...props} /> : <UsagePopover {...props} />;
}

function UsagePopover({ usage, align, side, children }: OpensProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	useReadWhileOpen(popup.open, usage);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={children} />
			<Popover.Portal>
				<Popover.Positioner align={align} side={side} sideOffset={4}>
					<Popover.Popup aria-label={t("title")} className={styles.popup} data-usage-panel="">
						<div className={styles.head}>
							<Popover.Title>{t("title")}</Popover.Title>
							<Refresh usage={usage} />
						</div>
						<Limits usage={usage} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function UsageSheet({ usage, children }: OpensProps) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const open = sheet.isOpen("usage");
	useReadWhileOpen(open, usage);
	return (
		<>
			{cloneElement(children, { onClick: () => sheet.open("usage") })}
			{open ? (
				<SheetFrame onClose={sheet.close} title={t("title")}>
					<div data-usage-panel="">
						<Limits usage={usage} />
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

/** Every agent's limits, and which agent the ring shows. */
function Limits({ usage }: { readonly usage: Reading }) {
	const { t } = useMessages(messages);
	const [agent, set] = usePreference(ShownAgent);
	const { overlap, error } = useAction();
	const name = useId();
	return (
		<>
			<UsagePanel shown={agent} usage={usage} />
			<fieldset className={styles.choice}>
				<legend>{t("inSidebar")}</legend>
				{AGENTS.map((each) => (
					<label key={each}>
						<input
							checked={each === agent}
							data-usage-show={each}
							name={name}
							onChange={() => void overlap((ctx) => set(each, ctx))}
							type="radio"
						/>
						{AGENT_NAMES[each]}
					</label>
				))}
			</fieldset>
			<ErrorLine text={error} />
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

/** The title bar's button: the first limit to run out, or a gauge while none is known. */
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
