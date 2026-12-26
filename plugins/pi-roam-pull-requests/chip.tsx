// The line under the message box: the number and status of the pull request the session works on, a link to its tab, and
// with several how many more there are, a press listing all. After Martin Gratzer's pull-request plugin (MIT, see
// LICENSE).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type MouseEvent, type ReactNode, useRef } from "react";
import type { PullSummary } from "./contract.ts";
import { PullPane } from "./contract.web.ts";
import { useSessionPulls, useWork } from "./feed.tsx";
import { useFooterRoom } from "./footer-room.ts";
import { usePullHref } from "./href.ts";
import { PullGlyph } from "./marks.tsx";
import { messages } from "./messages.ts";
import styles from "./pulls.module.css";
import { statusOf, worstOf } from "./status.ts";

const CONVERSATIONS = ["conversations"] as const;

export function Chip({ where: { session, conversation } }: ComposerButtonProps) {
	return session === undefined ? null : <InSession conversation={conversation} session={session} />;
}

function InSession({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ComposerButtonProps["where"]["conversation"];
}) {
	const { t } = useMessages(messages);
	const agent = useSessionAgent(session, CONVERSATIONS);
	const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : [];
	useWork(session, rows.find((row) => row.conversation === conversation)?.run.kind === "busy");
	const pulls = (useSessionPulls(session)?.pulls ?? []).map(({ pull }) => pull);
	const [first, ...others] = pulls;
	const chips = useRef<HTMLSpanElement>(null);
	useFooterRoom(chips, "--footer-room-pulls", first !== undefined);
	if (first === undefined) return null;
	const status = statusOf(first);
	const words = `${t("badge", first.ref.number, first.title)} · ${t(`status_${status}`)}`;
	return (
		<span className={styles.chips} data-several={others.length > 0 ? "" : undefined} ref={chips}>
			<PullLink className={styles.chip} label={words} pull={first} session={session}>
				<PullGlyph state={first.state} />
				<span>#{first.ref.number}</span>
				<span className={styles.chipStatus}>{t(`status_${status}`)}</span>
			</PullLink>
			{others.length === 0 ? null : <Others others={others} pulls={pulls} session={session} />}
		</span>
	);
}

/** A link to `pull` in its session's tab: opened beside the chat it stands in, where there is room for one. */
function PullLink({
	pull,
	session,
	label,
	className,
	onOpened,
	children,
}: {
	readonly pull: PullSummary;
	readonly session: SessionId;
	readonly label: string;
	readonly className: string | undefined;
	readonly onOpened?: () => void;
	readonly children: ReactNode;
}) {
	const href = usePullHref(session, pull.ref);
	const side = useSessionSide();
	const open = (event: MouseEvent) => {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (side !== undefined) {
			event.preventDefault();
			side.open(PullPane, pull.ref);
		}
		onOpened?.();
	};
	return (
		<a
			aria-label={label}
			className={className}
			data-pull-chip={pull.ref.number}
			data-status={statusOf(pull)}
			href={href}
			onClick={open}
			title={label}
		>
			{children}
		</a>
	);
}

/** `+2`, in the colour of the worst of the others when one needs someone; it opens the list of all. */
function Others({
	pulls,
	others,
	session,
}: {
	readonly pulls: readonly PullSummary[];
	readonly others: readonly PullSummary[];
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const several = new Set(pulls.map(({ ref }) => `${ref.host}/${ref.owner}/${ref.repo}`.toLowerCase())).size > 1;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				aria-label={t("more", others.length)}
				className={`${styles.chip} ${styles.more}`}
				data-pull-more={others.length}
				data-status={worstOf(others)}
			>
				+{others.length}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={4}>
					<Popover.Popup>
						<Popover.Title>{t("title")}</Popover.Title>
						<ul className={styles.list}>
							{pulls.map((pull) => {
								const status = t(`status_${statusOf(pull)}`);
								return (
									<li key={pull.url}>
										<PullLink
											className={styles.choice}
											label={`${t("badge", pull.ref.number, pull.title)} · ${status}`}
											onOpened={() => popup.onOpenChange(false)}
											pull={pull}
											session={session}
										>
											<PullGlyph state={pull.state} />
											<span className={styles.quiet}>
												{several ? pull.ref.repo : ""}#{pull.ref.number}
											</span>
											<span className={styles.choiceTitle}>{pull.title}</span>
											<span className={styles.chipStatus}>{status}</span>
										</PullLink>
									</li>
								);
							})}
						</ul>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
