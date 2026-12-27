// What happened in a service, the newest first.
import { formatTime, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks, useMe, useMessages, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import type { Line, Outcome } from "../activity.ts";
import type { Connection } from "../contract.ts";
import { messages } from "../messages.ts";
import type { ServiceId } from "../services.ts";
import { Titled } from "./parts.tsx";
import styles from "./styles.module.css";

const FIRST = 3;
const MORE = 25;
const RULE_TEXT = { allow: "ruleAllow", ask: "ruleAsk", never: "ruleNever" } as const;
const MADE = [
	"search_threads",
	"get_thread",
	"get_message",
	"list_labels",
	"list_drafts",
	"get_draft",
	"create_draft",
	"send_message",
	"search_files",
	"list_recent_files",
	"get_file_metadata",
	"read_file_content",
	"download_file_content",
	"list_shared_drives",
	"get_shared_drive_metadata",
] as const;
export type Made = (typeof MADE)[number];
/** A tool that comes with the plugin, whose name has words. */
export const madeOf = (tool: string): Made | undefined => MADE.find((one) => one === tool);

const SHORT = {
	asked: "outAsked",
	service: "outAsked",
	running: "outRunning",
	done: "outDone",
	failed: "outFailed",
	refused: "outRefused",
	declined: "outDeclined",
	unanswered: "outUnanswered",
	unclear: "outUnclear",
	changed: "outChanged",
} as const satisfies Record<Outcome, string>;

/** The last three, or all of them with where they happened and which rule decided. */
export function Activity({
	accounts,
	lines: all,
	service,
}: {
	readonly accounts: readonly Connection[];
	readonly lines: readonly Line[];
	readonly service: ServiceId;
}) {
	const { t } = useMessages(messages);
	const [whole, setWhole] = useState(false);
	const [most, setMost] = useState(MORE);
	const lines = useMemo(() => all.filter((line) => line.service === service), [all, service]);
	const shown = lines.slice(0, whole ? most : FIRST);
	const sessions = [...new Set(shown.flatMap(({ session }) => (session && whole ? [session as WorkspaceId] : [])))];
	const names = useTargetNames({ workspaces: sessions });
	return (
		<Titled
			end={
				lines.length > 0 ? (
					<button className={styles.linkButton} onClick={() => setWhole(!whole)} type="button">
						{t(whole ? "showFewer" : "showAllLines")}
					</button>
				) : undefined
			}
			title={t("latest")}
		>
			{lines.length === 0 ? (
				<p className={styles.quiet}>{t("nothingYet")}</p>
			) : (
				<ul className={`${styles.box} ${styles.activity}`}>
					{shown.map((line) => (
						<ActivityLine
							account={accounts.find(({ account }) => account === line.account)?.name ?? ""}
							key={line.line}
							line={line}
							session={names.workspaces.get(line.session as WorkspaceId)?.name}
							whole={whole}
						/>
					))}
				</ul>
			)}
			{whole && lines.length > most ? (
				<button className={styles.textButton} onClick={() => setMost(most + MORE)} type="button">
					{t("showMore")}
				</button>
			) : null}
		</Titled>
	);
}

function ActivityLine({
	account,
	line,
	session,
	whole,
}: {
	readonly account: string;
	readonly line: Line;
	readonly session: string | undefined;
	readonly whole: boolean;
}) {
	const { t } = useMessages(messages);
	const me = useMe();
	const links = useLinks();
	const { at, by, id, kind, outcome, rule, tool, who } = line;
	// Nobody knows of a mail that never got an end.
	const broken = kind === "send" && outcome === "running";
	const made = madeOf(tool);
	const mine = who === "person" && me?.kind === "person" && me.person === id;
	const caller = who === "person" ? t(mine ? "you" : "person") : t(who === "server" ? "pi" : who);
	const why =
		by === "none"
			? t("noRule")
			: by === "pi"
				? undefined
				: by === "changed"
					? t("toolChanged")
					: by === "others"
						? t("notAlone")
						: t("because", t(RULE_TEXT[rule]));
	const today = new Date(at).toDateString() === new Date().toDateString();
	return (
		<li data-outcome={outcome}>
			<span>{made ? t(made) : tool || t("notPossible")}</span>
			<span className={styles.quiet}>
				{account ? `${account} · ` : null}
				{t(kind === "send" && outcome === "done" ? "outSent" : SHORT[broken ? "unclear" : outcome])}
				{" · "}
				<time dateTime={new Date(at).toISOString()}>
					{formatTime(at, today ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" })}
				</time>
			</span>
			{whole ? (
				<span className={styles.quiet}>
					{caller}
					{session ? (
						<>
							{" · "}
							<a
								className={styles.inText}
								href={links.href({ kind: "workspace", workspace: line.session as SessionId })}
							>
								{session}
							</a>
						</>
					) : null}
					{why ? ` · ${why}` : null}
				</span>
			) : null}
		</li>
	);
}
