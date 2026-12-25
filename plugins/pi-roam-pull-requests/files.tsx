// The files a pull request changes, each folding open to its diff.

import { Button, HighlightedCode, Text } from "@earendil-works/elanor-react";
import {
	CodeLines,
	codeLanguage,
	ErrorLine,
	KeyboardArrowDownIcon,
	useCodeColors,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { FILES_PAGE, type PullDetail, type PullFile } from "./contract.ts";
import { messages } from "./messages.ts";
import { readPatch } from "./patch.ts";
import styles from "./pulls.module.css";
import { type PullsReader, useRead } from "./read.ts";

/** A diff longer than this waits folded. */
const LONG = 400;

export function Files({ detail, pulls, turn }: { detail: PullDetail; pulls: PullsReader; turn: number }) {
	const [pages, setPages] = useState<readonly number[]>([1]);
	return (
		<div className={styles.files}>
			{pages.map((page) => (
				<FilesPage key={page} page={page} pull={detail} pulls={pulls} turn={turn} />
			))}
			{detail.files > pages.length * FILES_PAGE ? (
				<MoreFiles onMore={() => setPages([...pages, pages.length + 1])} />
			) : null}
		</div>
	);
}

function MoreFiles({ onMore }: { readonly onMore: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Button hierarchy="secondary" onClick={onMore}>
			{t("moreFiles")}
		</Button>
	);
}

function FilesPage({ pull, pulls, page, turn }: { pull: PullDetail; pulls: PullsReader; page: number; turn: number }) {
	const { t } = useMessages(messages);
	const { value, error } = useRead(`${pull.url}\n${page}\n${turn}`, (ctx) =>
		pulls.files({ ref: pull.ref, page }, ctx),
	);
	if (value === undefined)
		return error === undefined ? <Text className={styles.quiet}>{t("reading")}</Text> : <ErrorLine text={error} />;
	return (
		<>
			{value.map((file) => (
				<File file={file} key={file.path} />
			))}
			<ErrorLine text={error} />
		</>
	);
}

function File({ file }: { readonly file: PullFile }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(file.additions + file.deletions <= LONG && file.status !== "removed");
	return (
		<section className={styles.file} data-pull-file={file.path}>
			<h3 className={styles.fileHead}>
				<Button aria-expanded={open} className={styles.fold} hierarchy="tertiary" onClick={() => setOpen(!open)}>
					<span aria-hidden className={styles.chevron}>
						<KeyboardArrowDownIcon />
					</span>
					<span className={styles.path}>
						{file.previous === undefined ? null : <span className={styles.quiet}>{file.previous} → </span>}
						{file.path}
					</span>
					<Lines additions={file.additions} deletions={file.deletions} />
				</Button>
			</h3>
			{!open ? null : file.patch === undefined ? (
				<Text className={styles.noPatch}>{t("noPatch")}</Text>
			) : (
				<Diff patch={file.patch} path={file.path} />
			)}
		</section>
	);
}

/** How many lines came and went. */
export function Lines({ additions, deletions }: { readonly additions: number; readonly deletions: number }) {
	return (
		<span className={styles.lines}>
			<span className={styles.added}>+{additions}</span> <span className={styles.removed}>−{deletions}</span>
		</span>
	);
}

const PLAIN = { from: 0, lines: [] };

function Diff({ patch, path }: { readonly patch: string; readonly path: string }) {
	const { rows, before, now } = useMemo(() => readPatch(patch), [patch]);
	const language = codeLanguage(path);
	const removed = useCodeColors(before.join("\n"), language, { from: 0, to: before.length });
	const present = useCodeColors(now.join("\n"), language, { from: 0, to: now.length });
	const texts = useMemo(() => rows.map((row) => row.text), [rows]);
	const line = useCallback(
		(index: number): ReactNode => {
			const row = rows[index];
			if (row === undefined) return null;
			if (row.kind === "hunk") return <span className={styles.hunk}>{row.text}</span>;
			const colors = row.kind === "remove" ? removed : present;
			const tokens = colors.lines[row.at - colors.from];
			return (
				<span className={styles.row} data-change={row.kind}>
					<span className={styles.number}>{row.old}</span>
					<span className={styles.number}>{row.new}</span>
					<span className={styles.sign}>{row.kind === "add" ? "+" : row.kind === "remove" ? "-" : " "}</span>
					<span>{tokens === undefined ? row.text : <HighlightedCode lines={[tokens]} />}</span>
				</span>
			);
		},
		[rows, removed, present],
	);
	return (
		<div className={styles.diff} data-selectable="">
			<CodeLines colors={PLAIN} line={line} lines={texts} onShown={nothing} />
		</div>
	);
}

const nothing = () => undefined;
