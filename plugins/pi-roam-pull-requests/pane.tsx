// The tab: a session's pull request whole. Its head stays; under it the overview (what it says, its checks, reviews and
// conversation) or its files. A session without one says why, and takes one by its address.

import { githubTags } from "@earendil-works/elanor-markdown/core";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import {
	Button,
	Heading,
	IconButton,
	Input,
	Link,
	SegmentedControl,
	SelectionControlAndLabel,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
import type { EpochMs, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	CloseIcon,
	ErrorLine,
	NotAvailable,
	OpenInNewIcon,
	RefreshIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import {
	type Check,
	type Problem,
	type PullDetail,
	type PullRef,
	Pulls,
	type Said,
	type SessionPulls,
} from "./contract.ts";
import { readAnew, useSessionPulls } from "./feed.tsx";
import { Files, Lines } from "./files.tsx";
import { type Chat, Hand } from "./hand.tsx";
import { ChecksDot, PullGlyph } from "./marks.tsx";
import { messages } from "./messages.ts";
import styles from "./pulls.module.css";
import { type PullsReader, useRead } from "./read.ts";
import { diffsHubOf, keyOf, pullsIn } from "./refs.ts";
import { workOn } from "./work.ts";

/** How often the tab reads its pull request again while seen: sooner while checks run. */
const RUNNING_MS = 20_000;
const STILL_MS = 60_000;

export function Pane({ session, conversation, route }: SidePartProps<PullRef | undefined>) {
	const { t } = useMessages(messages);
	const hold = useHeld(Pulls, {}, []);
	const answer = useSessionPulls(session);
	const ref = route.value ?? answer?.pulls[0]?.pull.ref;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "loading" || (ref === undefined && answer === undefined))
		return <Text className={styles.quiet}>{t("reading")}</Text>;
	const pulls = hold.held.plain;
	return (
		<div className={styles.pane} data-pull-pane="">
			{(answer?.pulls.length ?? 0) > 1 ? (
				<nav aria-label={t("title")} className={styles.others}>
					{answer!.pulls.map(({ pull }) => (
						<Button
							aria-pressed={ref !== undefined && keyOf(pull.ref) === keyOf(ref)}
							density="compact"
							hierarchy="tertiary"
							iconStart={<PullGlyph state={pull.state} />}
							key={pull.url}
							onClick={() => route.replace(pull.ref)}
						>
							#{pull.ref.number}
						</Button>
					))}
				</nav>
			) : null}
			{ref === undefined ? (
				<NoPull answer={answer} pulls={pulls} session={session} />
			) : (
				<Pull
					conversation={conversation}
					key={keyOf(ref)}
					watched={answer?.pulls.some((each) => each.watched && keyOf(each.pull.ref) === keyOf(ref)) ?? false}
					linked={answer?.pulls.some((each) => each.linked && keyOf(each.pull.ref) === keyOf(ref)) ?? false}
					onUnlinked={() => route.replace(undefined)}
					pulls={pulls}
					pullRef={ref}
					session={session}
				/>
			)}
		</div>
	);
}

/** No pull request: why, and a field taking one's address. */
function NoPull({
	answer,
	pulls,
	session,
}: {
	readonly answer: SessionPulls | undefined;
	readonly pulls: PullsReader;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	const action = useAction();
	const [ref] = pullsIn(text);
	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (ref === undefined) return;
		void action.run(async (ctx) => {
			await pulls.link({ session, ref }, ctx);
			await readAnew(session);
		});
	};
	return (
		<div className={styles.empty}>
			<PullGlyph state="draft" />
			<Heading level={2} size={5}>
				{t("none")}
			</Heading>
			<Text className={styles.quiet}>{t("noneWhy")}</Text>
			{answer?.problem === undefined ? null : <ProblemLine problem={answer.problem} />}
			<form className={styles.linkForm} onSubmit={submit}>
				<Input
					aria-label={t("address")}
					onChange={(event) => setText(event.target.value)}
					placeholder="https://github.com/owner/repo/pull/1"
					value={text}
				/>
				<Button disabled={ref === undefined} hierarchy="secondary" pending={action.pending} type="submit">
					{t("link")}
				</Button>
			</form>
			<ErrorLine text={action.error} />
		</div>
	);
}

function ProblemLine({ problem }: { readonly problem: Problem }) {
	const { t } = useMessages(messages);
	const words = { "no-gh": t("noGh"), "signed-out": t("signedOut"), failed: t("failed", problem.detail) };
	return <Text className={styles.problem}>{words[problem.kind]}</Text>;
}

function Pull({
	pullRef,
	pulls,
	session,
	conversation,
	linked,
	watched,
	onUnlinked,
}: {
	readonly pullRef: PullRef;
	readonly pulls: PullsReader;
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly linked: boolean;
	readonly watched: boolean;
	readonly onUnlinked: () => void;
}) {
	const { t } = useMessages(messages);
	const [turn, setTurn] = useState(0);
	const [face, setFace] = useState<"overview" | "files">("overview");
	// The files change with a push, not with each look at the checks.
	const [asked, setAsked] = useState(0);
	const { value: detail, error } = useRead(String(turn), (ctx) => pulls.detail({ ref: pullRef }, ctx));
	const unlink = useAction();
	const running = detail?.checks === "pending";
	const diffsHub = detail === undefined ? undefined : diffsHubOf(detail.ref, detail.public);
	useEffect(() => {
		const again = () => {
			if (document.visibilityState === "visible") setTurn((was) => was + 1);
		};
		const timer = setInterval(again, running ? RUNNING_MS : STILL_MS);
		document.addEventListener("visibilitychange", again);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", again);
		};
	}, [running]);
	if (detail === undefined)
		return error === undefined ? <Text className={styles.quiet}>{t("reading")}</Text> : <ErrorLine text={error} />;
	return (
		<>
			<header className={styles.head}>
				<div className={styles.headLine}>
					<span className={styles.state} data-pull-state={detail.state}>
						<PullGlyph state={detail.state} />
						{t(detail.state)}
					</span>
					<span className={styles.quiet}>
						{detail.ref.owner}/{detail.ref.repo} #{detail.ref.number}
					</span>
					<span className={styles.tools}>
						{linked ? (
							<IconButton
								aria-label={t("unlink")}
								density="compact"
								hierarchy="tertiary"
								onClick={() =>
									unlink.run(async (ctx) => {
										await pulls.unlink({ session, ref: pullRef }, ctx);
										await readAnew(session);
										onUnlinked();
									})
								}
								title={t("unlink")}
							>
								<CloseIcon />
							</IconButton>
						) : null}
						<IconButton
							aria-label={t("refresh")}
							density="compact"
							hierarchy="tertiary"
							onClick={() => {
								setTurn(turn + 1);
								setAsked(asked + 1);
								void readAnew(session);
							}}
							title={t("refresh")}
						>
							<RefreshIcon />
						</IconButton>
						{diffsHub === undefined ? null : (
							<Link
								className={styles.outside}
								data-pull-diffshub=""
								href={diffsHub}
								rel="noreferrer"
								target="_blank"
								variant="inherit"
							>
								{t("openDiffsHub")}
								<OpenInNewIcon />
							</Link>
						)}
						<Link className={styles.outside} href={detail.url} rel="noreferrer" target="_blank">
							{t("openOutside")}
							<OpenInNewIcon />
						</Link>
					</span>
				</div>
				<Heading level={2} size={5}>
					{detail.title}
				</Heading>
				<div className={styles.meta}>
					<span>{detail.author}</span>
					<span className={styles.branches}>
						<code>{detail.base}</code> ← <code>{detail.head}</code>
					</span>
					<span>{t("commits", detail.commits)}</span>
					<Lines additions={detail.additions} deletions={detail.deletions} />
					{detail.labels.map((label) => (
						<span className={styles.label} key={label}>
							{label}
						</span>
					))}
				</div>
				{detail.state === "open" || detail.state === "draft" ? (
					<Watch pullRef={detail.ref} pulls={pulls} session={session} watched={watched} />
				) : null}
				<ErrorLine text={error ?? unlink.error} />
				<SegmentedControl.Root
					density="compact"
					onValueChange={([next]) => next !== undefined && setFace(next)}
					value={[face]}
				>
					<SegmentedControl.Item value="overview">{t("overview")}</SegmentedControl.Item>
					<SegmentedControl.Item value="files">{t("files", detail.files)}</SegmentedControl.Item>
				</SegmentedControl.Root>
			</header>
			<div className={styles.body} data-pull-body="" key={face}>
				{face === "files" ? (
					<Files detail={detail} pulls={pulls} turn={`${asked} ${detail.sha ?? ""}`} />
				) : (
					<Overview chat={{ session, conversation }} detail={detail} />
				)}
			</div>
		</>
	);
}

/** The switch that has the pull request's news wake the session's agent. */
function Watch({
	pullRef,
	pulls,
	session,
	watched,
}: {
	readonly pullRef: PullRef;
	readonly pulls: PullsReader;
	readonly session: SessionId;
	readonly watched: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const why = useId();
	return (
		<div className={styles.watch}>
			<SelectionControlAndLabel
				control={
					<Switch.Root
						aria-describedby={why}
						checked={watched}
						data-pull-watch=""
						disabled={action.pending}
						onCheckedChange={(on) =>
							void action.run(async (ctx) => {
								await pulls.watch({ session, ref: pullRef, on }, ctx);
								await readAnew(session);
							})
						}
					>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{t("watch")}
			</SelectionControlAndLabel>
			<span className={styles.quiet} id={why}>
				{t("watchWhy")}
			</span>
			<ErrorLine text={action.error} />
		</div>
	);
}

function Overview({ detail, chat }: { readonly detail: PullDetail; readonly chat: Chat }) {
	const { t } = useMessages(messages);
	const work = workOn(detail);
	const open = detail.state === "open" || detail.state === "draft";
	return (
		<>
			{open && detail.conflicts ? <Text className={styles.problem}>{t("conflictsLong", detail.base)}</Text> : null}
			{work.conflicts === undefined ? null : <HandLine chat={chat} words={work.conflicts} />}
			<Words text={detail.body} />
			<Checks chat={chat} checks={detail.allChecks} state={detail.checks} work={work.checks} />
			{detail.reviewers.length === 0 ? null : (
				<Part title={t("reviews")}>
					<ul className={styles.list}>
						{detail.reviewers.map(({ name, state }) => (
							<li className={styles.item} key={name}>
								<span className={styles.itemName}>{name}</span>
								<span className={styles.outcome} data-outcome={state}>
									{t(`review_${state}`)}
								</span>
							</li>
						))}
					</ul>
				</Part>
			)}
			{detail.said.length === 0 ? null : (
				<Part title={t("conversation")}>
					{work.threads === undefined ? null : <HandLine chat={chat} words={work.threads} />}
					{detail.saidBefore === 0 ? null : (
						<Link href={detail.url} rel="noreferrer" target="_blank">
							{t("saidBefore", detail.saidBefore)}
						</Link>
					)}
					{detail.said.map((said) => (
						<Remark key={`${said.kind}:${said.url}:${said.at}`} said={said} />
					))}
				</Part>
			)}
		</>
	);
}

/** The button in a line of its own, as wide as its words. */
function HandLine(props: { readonly chat: Chat; readonly words: string }) {
	return (
		<div className={styles.hand}>
			<Hand {...props} />
		</div>
	);
}

function Part({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className={styles.part}>
			<Heading level={3} size={6}>
				{title}
			</Heading>
			{children}
		</section>
	);
}

const ORDER: readonly Check["state"][] = ["failing", "pending", "passing", "skipped"];

/** The checks, the ones to look at first; the ones that went well wait folded. */
function Checks({
	checks,
	state,
	chat,
	work,
}: {
	readonly checks: readonly Check[];
	readonly state: PullDetail["checks"];
	readonly chat: Chat;
	readonly work: string | undefined;
}) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	if (checks.length === 0 || state === "none") return null;
	const count = (of: Check["state"]) => checks.filter((check) => check.state === of).length;
	const sorted = [...checks].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
	const loud = sorted.filter((check) => check.state === "failing" || check.state === "pending");
	const shown = all ? sorted : loud;
	const words = ORDER.filter((each) => count(each) > 0).map((each) => t(`count_${each}`, count(each)));
	return (
		<Part title={t("checks")}>
			<div className={styles.item}>
				<ChecksDot state={state} />
				<span className={styles.itemName}>{words.join(" · ")}</span>
				{work === undefined ? null : <Hand chat={chat} words={work} />}
				{loud.length === sorted.length ? null : (
					<Button aria-expanded={all} density="compact" hierarchy="tertiary" onClick={() => setAll(!all)}>
						{all ? t("fewer") : t("all", sorted.length)}
					</Button>
				)}
			</div>
			<ul className={styles.list}>
				{shown.map((check, at) => (
					<li className={styles.item} data-pull-check={check.state} key={`${check.group}/${check.name}/${at}`}>
						<ChecksDot state={check.state} />
						<span className={styles.itemName}>
							{check.group === "" ? null : <span className={styles.quiet}>{check.group} / </span>}
							{check.name}
						</span>
						{check.url.startsWith("https://") ? (
							<Link href={check.url} rel="noreferrer" target="_blank" variant="inherit">
								{t("details")}
							</Link>
						) : null}
					</li>
				))}
			</ul>
		</Part>
	);
}

function Remark({ said }: { readonly said: Said }) {
	const { t } = useMessages(messages);
	const done = said.resolved === true;
	const [open, setOpen] = useState(!done);
	return (
		<article className={styles.remark} data-pull-said={said.kind}>
			<div className={styles.remarkHead}>
				<strong>{said.author}</strong>
				{said.outcome === undefined ? null : (
					<span className={styles.outcome} data-outcome={said.outcome}>
						{t(`review_${said.outcome}`)}
					</span>
				)}
				<Link className={styles.quiet} href={said.url} rel="noreferrer" target="_blank" variant="inherit">
					<TimeAgo at={Date.parse(said.at) as EpochMs} />
				</Link>
				{said.path === undefined ? null : (
					<code className={styles.path}>
						{said.path}
						{said.line === undefined ? "" : `:${said.line}`}
					</code>
				)}
				{said.outdated === true && !done ? <span className={styles.quiet}>{t("outdated")}</span> : null}
				{done ? (
					<Button aria-expanded={open} density="compact" hierarchy="tertiary" onClick={() => setOpen(!open)}>
						{t("resolved")}
					</Button>
				) : null}
			</div>
			{open ? (
				<>
					<Words text={said.body} />
					{said.replies.map((reply) => (
						<div className={styles.reply} key={`${reply.url}:${reply.at}`}>
							<div className={styles.remarkHead}>
								<strong>{reply.author}</strong>
								<TimeAgo at={Date.parse(reply.at) as EpochMs} className={styles.quiet} />
							</div>
							<Words text={reply.body} />
						</div>
					))}
				</>
			) : null}
		</article>
	);
}

/** GitHub's Markdown, without the notes its templates hide in comments. */
function Words({ text }: { readonly text: string }) {
	const shown = text.replace(/<!--[\s\S]*?-->/g, "").trim();
	return shown === "" ? null : (
		<div className={styles.words} data-selectable="">
			<Markdown allowedTags={githubTags} breaks text={shown} />
		</div>
	);
}
