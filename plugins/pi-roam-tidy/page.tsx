// The page: the person's rule, which shows what it would archive before it is turned on, and what was archived and why,
// each with Restore.

import { Button, ButtonLink, Heading, Input, SegmentedControl, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ArchiveIcon,
	CheckRow,
	ErrorLine,
	RowList,
	useAction,
	useLinks,
	useMessages,
	useSelection,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { Loading, openArchive } from "./archive-sheet.tsx";
import { messages } from "./messages.ts";
import { type Calls, daysOf, useCalls, useRead } from "./on-page.ts";
import { DAYS_MAX, type Done, type Rule, type RuleTerms } from "./own.ts";
import { Folded, Words } from "./pick-list.tsx";
import { AllProjects } from "./selections.ts";
import styles from "./tidy.module.css";

export function TidyScreen() {
	const { t } = useMessages(messages);
	const { calls, error } = useCalls();
	const rule = useRead("rule", (mine, ctx) => mine.rule({}, ctx));
	return (
		<div className={styles.page} data-tidy-page="">
			<div className={styles.column}>
				<div className={styles.head}>
					<Heading level={1} size={4}>
						{t("title")}
					</Heading>
					<Button
						data-tidy-now=""
						hierarchy="secondary"
						iconStart={<ArchiveIcon />}
						onClick={() => openArchive({ kind: "all" })}
					>
						{t("archiveNow")}
					</Button>
				</div>
				<ErrorLine text={error ?? (rule.kind === "failed" ? rule.error : undefined)} />
				{rule.kind === "ready" && calls !== undefined ? <RulePart calls={calls} rule={rule.value} /> : null}
				<History calls={calls} />
			</div>
		</div>
	);
}

function RulePart({ rule, calls }: { readonly rule: Rule; readonly calls: Calls }) {
	const { t } = useMessages(messages);
	const id = useId();
	const action = useAction();
	const [editing, setEditing] = useState(false);
	const names = useTargetNames({ workspaces: rule.places ?? [] });
	const where =
		rule.places === null
			? t("everywhere")
			: rule.places.map((place) => names.workspaces.get(place)?.name ?? t("unknownPlace")).join(", ");
	return (
		<section aria-labelledby={id} className={styles.rule} data-tidy-rule={rule.on ? "on" : "off"}>
			<div className={styles.ruleHead}>
				<div className={styles.ruleWords}>
					<h2 className={styles.partTitle} id={id}>
						{t("ruleTitle")}
					</h2>
					<Text>{rule.on ? `${t("ruleOn", rule.days)} · ${where}` : t("ruleOff")}</Text>
					{!rule.on ? null : rule.trouble !== "" ? (
						<Text className={styles.warn}>{t("trouble", rule.trouble)}</Text>
					) : (
						<Text className={styles.quiet}>
							{rule.lookedAt === 0 ? t("firstLook") : t("lastLook", rule.lookedAt, rule.archived)}
						</Text>
					)}
				</div>
				{editing ? null : (
					<div className={styles.acts}>
						<Button
							data-tidy-edit=""
							hierarchy={rule.on ? "tertiary" : "secondary"}
							onClick={() => setEditing(true)}
						>
							{t(rule.on ? "change" : "turnOn")}
						</Button>
						{rule.on ? (
							<Button
								data-tidy-off=""
								hierarchy="tertiary"
								onClick={() => void action.run((ctx) => calls.turnOff({}, ctx))}
								pending={action.pending}
							>
								{t("turnOff")}
							</Button>
						) : null}
					</div>
				)}
			</div>
			<ErrorLine text={action.error} />
			{editing ? <RuleForm calls={calls} onEnd={() => setEditing(false)} rule={rule} /> : null}
		</section>
	);
}

/** The rule's days and places, and what it would archive now with them: nothing is turned on unseen. */
function RuleForm({ rule, calls, onEnd }: { readonly rule: Rule; readonly calls: Calls; readonly onEnd: () => void }) {
	const { t } = useMessages(messages);
	const id = useId();
	const action = useAction();
	const [typed, setTyped] = useState(String(rule.days));
	const [chosen, setChosen] = useState(rule.places !== null);
	const [places, setPlaces] = useState<ReadonlySet<WorkspaceId>>(new Set(rule.places ?? []));
	const projects = useSelection(AllProjects, { workspace: PI_WORKSPACE });
	const days = /^\d+$/.test(typed.trim()) ? Number(typed) : 0;
	const wrong = days < 1 || days > DAYS_MAX ? t("badDays") : chosen && places.size === 0 ? t("pickOne") : undefined;
	const terms: RuleTerms = { days, places: chosen ? [...places] : null };
	const turnOn = async () => {
		const done = await action.run((ctx) => calls.turnOn(terms, ctx));
		if (done.kind === "done") onEnd();
	};
	const [seen, setSeen] = useState(false);
	return (
		<div className={styles.form}>
			<Text className={styles.quiet}>{t("ruleWhat")}</Text>
			<div className={styles.field}>
				<label htmlFor={`${id}-days`}>{t("days")}</label>
				<Input
					className={styles.days}
					data-tidy-days=""
					id={`${id}-days`}
					inputMode="numeric"
					onChange={(event) => setTyped(event.currentTarget.value)}
					value={typed}
				/>
			</div>
			<div className={styles.field}>
				<span id={`${id}-where`}>{t("where")}</span>
				<SegmentedControl.Root
					aria-labelledby={`${id}-where`}
					onValueChange={([next]) => next !== undefined && setChosen(next === "chosen")}
					value={[chosen ? "chosen" : "all"]}
				>
					<SegmentedControl.Item value="all">{t("everywhere")}</SegmentedControl.Item>
					<SegmentedControl.Item value="chosen">{t("chosen")}</SegmentedControl.Item>
				</SegmentedControl.Root>
			</div>
			{chosen && projects.kind === "ready" ? (
				<>
					<RowList>
						{projects.rows.map(({ row, name }) => (
							<CheckRow
								checked={places.has(row as WorkspaceId)}
								key={row}
								label={name}
								onChange={(on) =>
									setPlaces((before) => {
										const next = new Set(before);
										if (on) next.add(row as WorkspaceId);
										else next.delete(row as WorkspaceId);
										return next;
									})
								}
							/>
						))}
					</RowList>
					{projects.moreAfter ? (
						<Button hierarchy="tertiary" onClick={() => void action.run(projects.more)}>
							{t("more")}
						</Button>
					) : null}
				</>
			) : null}
			{wrong !== undefined ? (
				<Text className={styles.warn}>{wrong}</Text>
			) : (
				<Preview onSeen={setSeen} terms={terms} />
			)}
			<ErrorLine text={action.error} />
			<div className={styles.acts}>
				<Button
					data-tidy-on=""
					// Nobody turns it on before the page says what goes.
					disabled={wrong !== undefined || !seen}
					hierarchy="primary"
					onClick={() => void turnOn()}
					pending={action.pending}
				>
					{t(rule.on ? "save" : "turnOn")}
				</Button>
				<Button hierarchy="tertiary" onClick={onEnd}>
					{t("cancel")}
				</Button>
			</div>
		</div>
	);
}

function Preview({ terms, onSeen }: { readonly terms: RuleTerms; readonly onSeen: (seen: boolean) => void }) {
	const { t } = useMessages(messages);
	const key = JSON.stringify(terms);
	const read = useRead(
		`preview:${key}`,
		async (mine, ctx) => {
			onSeen(false);
			const found = await mine.preview(terms, ctx);
			onSeen(true);
			return found;
		},
		true,
	);
	const rows = read.kind === "ready" ? [...read.value.rows, ...read.value.left] : [];
	const names = useTargetNames({ workspaces: [...new Set(rows.map(({ place }) => place))] });
	if (read.kind === "loading") return <Loading />;
	if (read.kind === "failed") return <ErrorLine text={read.error} />;
	const { rows: goes, left, unsure } = read.value;
	const items = (of: typeof goes) =>
		of.map((row) => (
			<li className={styles.item} data-tidy-preview={row.session} key={row.session}>
				<Words place={names.workspaces.get(row.place)?.name} row={row} />
			</li>
		));
	return (
		<div className={styles.preview} data-tidy-would={goes.length}>
			<h3 className={styles.groupTitle}>{t("wouldGo", goes.length)}</h3>
			{unsure.length === 0 ? null : <Text className={styles.warn}>{t("trouble", "unsure")}</Text>}
			{goes.length === 0 ? null : <ul className={`${styles.items} ${styles.short}`}>{items(goes)}</ul>}
			{left.length === 0 ? null : (
				<Folded count={left.length} title={t("wouldStay")}>
					{items(left)}
				</Folded>
			)}
		</div>
	);
}

const PAGE = 50;

function History({ calls }: { readonly calls: Calls | undefined }) {
	const { t } = useMessages(messages);
	const id = useId();
	const [limit, setLimit] = useState(PAGE);
	const read = useRead(`history:${limit}`, (mine, ctx) => mine.history({ limit, archived: false, batch: null }, ctx));
	const batches = new Map<string, Done[]>();
	if (read.kind === "ready")
		for (const row of read.value.rows) batches.set(row.batch, [...(batches.get(row.batch) ?? []), row]);
	return (
		<section aria-labelledby={id} className={styles.history}>
			<h2 className={styles.partTitle} id={id}>
				{t("history")}
			</h2>
			{read.kind === "failed" ? <ErrorLine text={read.error} /> : null}
			{read.kind === "ready" && batches.size === 0 ? <Text className={styles.quiet}>{t("noHistory")}</Text> : null}
			{[...batches].map(([batch, rows]) => (
				<Batch calls={calls} key={batch} rows={rows} />
			))}
			{read.kind === "ready" && read.value.more && limit < 500 ? (
				<Button hierarchy="tertiary" onClick={() => setLimit(Math.min(500, limit + PAGE))}>
					{t("more")}
				</Button>
			) : null}
		</section>
	);
}

/** What went together: when, by whom, and each with why it could go. */
function Batch({ rows, calls }: { readonly rows: readonly Done[]; readonly calls: Calls | undefined }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const action = useAction();
	const names = useTargetNames({ workspaces: [...new Set(rows.map(({ place }) => place))] });
	const [first] = rows;
	const away = rows.filter(({ restoredAt }) => restoredAt === 0);
	const [refused, setRefused] = useState(0);
	const restore = async (which: readonly Done[]) => {
		if (calls === undefined) return;
		const sessions = which.map(({ session }) => session);
		const done = await action.run((ctx) => calls.restore({ kind: "sessions", sessions }, ctx));
		if (done.kind === "done") setRefused(done.value.refused);
	};
	return (
		<div className={styles.batch} data-tidy-batch={first!.by}>
			<div className={styles.groupHead}>
				<Text className={styles.quiet}>{`${t("at", first!.at)} · ${t("by", first!.by)}`}</Text>
				{away.length < 2 ? null : (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => void restore(away)}
						pending={action.pending}
					>
						{t("restoreAll", away.length)}
					</Button>
				)}
			</div>
			<ul className={styles.items}>
				{rows.map((row) => (
					<li className={styles.item} data-tidy-done-row={row.session} key={`${row.session}:${row.at}`}>
						<span className={styles.words}>
							<span className={styles.name} title={row.name}>
								{row.name}
							</span>
							<span className={styles.facts}>
								<span>{t("idle", daysOf(row.idle))}</span>
								<span className={styles.place}>{names.workspaces.get(row.place)?.name}</span>
							</span>
						</span>
						{row.restoredAt === 0 ? (
							<Button
								density="compact"
								hierarchy="tertiary"
								onClick={() => void restore([row])}
								pending={action.pending}
							>
								{t("restore")}
							</Button>
						) : (
							<ButtonLink
								density="compact"
								hierarchy="tertiary"
								// Cast: a session is a workspace, by the same id.
								href={links.href({ kind: "workspace", workspace: row.session as string as WorkspaceId })}
							>
								{t("restored")}
							</ButtonLink>
						)}
					</li>
				))}
			</ul>
			<ErrorLine text={action.error ?? (refused === 0 ? undefined : t("refused", refused))} />
		</div>
	);
}
