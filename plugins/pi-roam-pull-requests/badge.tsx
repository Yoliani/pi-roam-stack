// A session's pull request beside it in a sidebar: its glyph, number and checks, a link opening it in the session.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionPulls, useWork } from "./feed.tsx";
import { usePullHref } from "./href.ts";
import { ChecksDot, PullGlyph } from "./marks.tsx";
import { messages } from "./messages.ts";
import styles from "./pulls.module.css";
import { isOver, statusOf, worstOf } from "./status.ts";

export function Badge({ session, working }: { readonly session: SessionId; readonly working: boolean }) {
	const { t } = useMessages(messages);
	const answer = useSessionPulls(session);
	useWork(session, working);
	const [first, ...others] = (answer?.pulls ?? []).map(({ pull }) => pull);
	const href = usePullHref(session, first?.ref);
	if (first === undefined) return null;
	const pull = first;
	const over = isOver(pull.state);
	const worst = worstOf(others);
	const words = [
		t("badge", pull.ref.number, pull.title),
		t(`status_${statusOf(pull)}`),
		...(others.length === 0 ? [] : [t("more", others.length)]),
		...(worst === undefined ? [] : [t(`status_${worst}`)]),
	].join(" · ");
	return (
		<a aria-label={words} className={styles.badge} data-pull-badge={pull.ref.number} href={href} title={words}>
			<PullGlyph state={pull.state} />
			<span>#{pull.ref.number}</span>
			{over ? null : <ChecksDot state={pull.conflicts ? "failing" : pull.checks} />}
			{others.length === 0 ? null : (
				<span className={styles.badgeMore} data-status={worst}>
					+{others.length}
				</span>
			)}
		</a>
	);
}
