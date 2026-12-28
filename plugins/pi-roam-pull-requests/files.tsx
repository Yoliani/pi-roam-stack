// The files a pull request changes, each folding open to its diff. Only those near the screen are drawn line by line.

import { Button, HighlightedCode, type HighlightedLines, Text } from "@earendil-works/elanor-react";
import {
	CodeLines,
	codeLanguage,
	ErrorLine,
	KeyboardArrowDownIcon,
	useCodeColors,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { Fragment, memo, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { FILES_PAGE, type PullDetail, type PullFile } from "./contract.ts";
import { messages } from "./messages.ts";
import { useDrawn } from "./near.ts";
import { type Patch, readPatch } from "./patch.ts";
import styles from "./pulls.module.css";
import { type PullsReader, useRead } from "./read.ts";
import { changedWords, type Marks } from "./words.ts";

/** A diff longer than this waits folded. */
const LONG = 400;

export function Files({ detail, pulls, turn }: { detail: PullDetail; pulls: PullsReader; turn: string }) {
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

function FilesPage({ pull, pulls, page, turn }: { pull: PullDetail; pulls: PullsReader; page: number; turn: string }) {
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

const File = memo(function File({ file }: { readonly file: PullFile }) {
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
});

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
	const read = useMemo(() => readPatch(patch), [patch]);
	const texts = useMemo(() => read.rows.map((row) => row.text), [read]);
	const text = useMemo(() => texts.join("\n"), [texts]);
	const box = useRef<HTMLDivElement>(null);
	const drawn = useDrawn(box);
	return (
		<div className={styles.diff} data-pull-diff={drawn ? "drawn" : "plain"} data-selectable="" ref={box}>
			{drawn ? <Rows patch={read} path={path} texts={texts} /> : <span className={styles.plain}>{text}</span>}
		</div>
	);
}

function Rows({
	patch,
	path,
	texts,
}: {
	readonly patch: Patch;
	readonly path: string;
	readonly texts: readonly string[];
}) {
	const { rows, before, now } = patch;
	const words = useMemo(() => changedWords(rows), [rows]);
	const language = codeLanguage(path);
	const removed = useCodeColors(before.join("\n"), language, { from: 0, to: before.length });
	const present = useCodeColors(now.join("\n"), language, { from: 0, to: now.length });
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
					<span>
						<Code marks={words.get(index)} text={row.text} tokens={tokens} />
					</span>
				</span>
			);
		},
		[rows, words, removed, present],
	);
	return <CodeLines colors={PLAIN} line={line} lines={texts} onShown={nothing} />;
}

/** A line's text in its colours, once they are there, its changed words marked. */
function Code({
	text,
	tokens,
	marks,
}: {
	readonly text: string;
	readonly tokens: HighlightedLines[number] | undefined;
	readonly marks: Marks | undefined;
}) {
	if (marks === undefined) return tokens === undefined ? text : <HighlightedCode lines={[tokens]} />;
	const parts: ReactNode[] = [];
	const part = (from: number, to: number) => (
		<HighlightedCode lines={[cut(tokens ?? [{ content: text }], from, to)]} />
	);
	let at = 0;
	for (const [from, to] of marks) {
		parts.push(
			<Fragment key={from}>
				{part(at, from)}
				<mark className={styles.word}>{part(from, to)}</mark>
			</Fragment>,
		);
		at = to;
	}
	return [...parts, <Fragment key="rest">{part(at, text.length)}</Fragment>];
}

/** The tokens of a line's text from `from` to `to`. */
function cut(tokens: HighlightedLines[number], from: number, to: number): HighlightedLines[number] {
	let at = 0;
	return tokens.flatMap((token) => {
		const start = at;
		at += token.content.length;
		const content = token.content.slice(Math.max(0, from - start), Math.max(0, to - start));
		return content === "" ? [] : [{ ...token, content }];
	});
}

const nothing = () => undefined;
