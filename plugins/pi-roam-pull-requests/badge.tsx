// A session's pull request beside it in a sidebar: its glyph, number and checks, a link opening it in the session.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { PullPane } from "./contract.web.ts";
import { readAnew, useSessionPulls } from "./feed.tsx";
import { ChecksDot, PullGlyph } from "./marks.tsx";
import { messages } from "./messages.ts";
import styles from "./pulls.module.css";
import { pullRoute } from "./route.ts";

export function Badge({ session, working }: { readonly session: SessionId; readonly working: boolean }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const answer = useSessionPulls(session);
	// A run that ended may have pushed, or opened one.
	const was = useRef(working);
	useEffect(() => {
		if (was.current && !working) void readAnew(session);
		was.current = working;
	}, [working, session]);
	const [first, ...others] = answer?.pulls ?? [];
	if (first === undefined) return null;
	const { pull } = first;
	const over = pull.state === "merged" || pull.state === "closed";
	const piece = ["~side", PullPane.part, ...pullRoute.format(pull.ref)];
	const words = [
		t("badge", pull.ref.number, pull.title),
		t(pull.state),
		...(over || pull.checks === "none" ? [] : [t(`checks_${pull.checks}`)]),
		...(over || !pull.conflicts ? [] : [t("conflicts")]),
	].join(" · ");
	return (
		<a
			aria-label={words}
			className={styles.badge}
			data-pull-badge={pull.ref.number}
			href={links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp, piece })}
			title={words}
		>
			<PullGlyph state={pull.state} />
			<span>#{pull.ref.number}</span>
			{over ? null : <ChecksDot state={pull.conflicts ? "failing" : pull.checks} />}
			{others.length === 0 ? null : <span className={styles.quiet}>+{others.length}</span>}
		</a>
	);
}
