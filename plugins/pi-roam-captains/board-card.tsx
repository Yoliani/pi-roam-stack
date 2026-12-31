// The crew's board on its card: where claims overlap, what each session holds, and what was said, with what telling it
// cost. And in a crew session's chat the line for what it got. All of it is other sessions' words: shown as plain text.

import { Button } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyboardArrowDownIcon,
	PickRow,
	RowList,
	useAction,
	useLinks,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { Fragment, useEffect, useId, useState } from "react";
import styles from "./captains.module.css";
import { type BoardNow, CrewKind, type Post, type PostKind } from "./contract.ts";
import { messages } from "./messages.ts";
import type { BoardNewsData } from "./turns.ts";

const READ = ["boardNow"] as const;

/** The posts a page of it has, and how many show until the person asks for more. */
const PAGE = 20;
const SHOWN = 5;

/** How many files of a claim show before the rest is only counted. */
const FILES_SHOWN = 3;

export type BoardHere = {
	readonly now: BoardNow;
	/** More of its posts, the newest first. */
	readonly posts: readonly Post[];
	/** Gets those before the oldest here; `undefined`: there are none. */
	readonly older: (() => void) | undefined;
	readonly error: string | undefined;
};

/** The board of captain `captain`'s crew; `undefined` while it is off or not read yet. Off, nothing is asked for. */
export function useBoard(captain: WorkspaceId): BoardHere | "failed" | undefined {
	const things = useThings(captain, { kind: CrewKind, from: "here" });
	const thing = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, captain, thing === undefined ? undefined : idOf(CrewKind, thing), READ);
	const crew = hold.kind === "ready" ? hold.held : undefined;
	const cap = crew?.data.boardNow.cap ?? 0;
	const tick = crew?.data.boardNow.tick;
	const { overlap, error } = useAction(crew);
	const [now, setNow] = useState<BoardNow | "failed">();
	const [before, setBefore] = useState<{ readonly posts: readonly Post[]; readonly next: number | null }>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a change of the board asks for another read
	useEffect(() => {
		if (crew === undefined || cap === 0) return setNow(undefined);
		let current = true;
		void overlap((ctx) => crew.can.read!.board({ limit: PAGE }, ctx)).then((reply) => {
			if (current) setNow((last) => (reply.kind === "done" ? reply.value : (last ?? "failed")));
		});
		return () => {
			current = false;
		};
	}, [crew, cap, tick, overlap]);
	if (now === undefined || now === "failed" || crew === undefined || cap === 0)
		return cap === 0 ? undefined : now === "failed" ? now : undefined;
	const first = now.posts;
	const oldest = first.at(-1)?.seq ?? 0;
	const next = before === undefined ? now.next : before.next;
	return {
		now,
		posts: [...first, ...(before?.posts.filter(({ seq }) => seq < oldest) ?? [])],
		older:
			next === null
				? undefined
				: () =>
						void overlap((ctx) => crew.can.read!.board({ before: next, limit: PAGE }, ctx)).then((reply) => {
							if (reply.kind === "done")
								// What moved off the first page meanwhile stays between the two.
								setBefore({
									posts: [...(before?.posts ?? first), ...reply.value.posts],
									next: reply.value.next,
								});
						}),
		error,
	};
}

/** Where two sessions claim the same. */
export function Overlaps({ board }: { readonly board: BoardNow }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const label = useId();
	if (board.overlaps.length === 0) return null;
	return (
		<section aria-labelledby={label} data-captain-group="overlaps">
			<h3 className={styles.cardTitle} id={label}>
				{t("overlaps")} <span>{board.overlaps.length}</span>
			</h3>
			<ul className={styles.overlaps}>
				{board.overlaps.map(({ sessions, files }) => (
					<li data-captain-overlap="" key={sessions.map(({ session }) => session).join()}>
						<p>
							{sessions.map(({ session, name }, index) => (
								<Fragment key={session}>
									{index === 0 ? null : ` ${t("and")} `}
									<a href={links.href({ kind: "workspace", workspace: session })}>{name}</a>
								</Fragment>
							))}
						</p>
						<code>{files.join(", ")}</code>
					</li>
				))}
			</ul>
			<p className={styles.boardNote}>{t("overlapsHint")}</p>
		</section>
	);
}

/** Under session `session`: what it claims, or that the board doesn't reach it. */
export function Claims({ session, board }: { readonly session: WorkspaceId; readonly board: BoardNow | undefined }) {
	const { t } = useMessages(messages);
	const claim = board?.claims.find((each) => each.session === session);
	const apart = board?.apart.find((each) => each.session === session);
	if (apart !== undefined)
		return (
			<p className={styles.boardLine} data-captain-apart={apart.why}>
				{t(apart.why === "harness" ? "boardApart" : "boardBlind")}
			</p>
		);
	if (claim === undefined) return null;
	const more = claim.files.length - FILES_SHOWN;
	return (
		<p className={styles.boardLine} data-captain-claim="" title={claim.files.join("\n")}>
			{t("claims", claim.files.slice(0, FILES_SHOWN))}
			{more > 0 ? t("claimsMore", more) : ""}
			{claim.atWork ? "" : ` · ${t("atRest")}`}
		</p>
	);
}

/** What was said on it, the newest first. */
export function Board({ board }: { readonly board: BoardHere }) {
	const { t } = useMessages(messages);
	const label = useId();
	const [open, setOpen] = useState(false);
	const { now, posts, older, error } = board;
	const { posts: times, characters } = now.delivered;
	return (
		<section aria-labelledby={label} data-captain-board="">
			<h3 className={styles.cardTitle} id={label}>
				{t("board")} <span data-captain-board-used="">{t("boardUsed", now.used, now.cap)}</span>
			</h3>
			{now.used >= now.cap ? (
				<p className={styles.boardFull} data-captain-board-full="">
					{t("boardFull")}
				</p>
			) : null}
			{posts.length === 0 ? <p className={styles.boardNote}>{t("boardEmpty")}</p> : null}
			<ul className={styles.posts}>
				{(open ? posts : posts.slice(0, SHOWN)).map(({ seq, kind, name, at, text, files }) => (
					<li data-captain-post-kind={kind} key={seq}>
						<PostHead kind={kind} name={name} />
						<TimeAgo at={at} />
						<PostBody files={files} text={text} />
					</li>
				))}
			</ul>
			<div className={styles.boardMore}>
				{open && older !== undefined ? (
					<Button className={styles.cardMore} hierarchy="tertiary" onClick={older}>
						{t("boardOlder")}
					</Button>
				) : null}
				{posts.length > SHOWN ? (
					<Button
						aria-expanded={open}
						className={styles.cardMore}
						data-captain-board-more=""
						hierarchy="tertiary"
						onClick={() => setOpen(!open)}
					>
						{open ? t("boardFewer") : t("boardMore", posts.length - SHOWN)}
					</Button>
				) : null}
			</div>
			<ErrorLine text={error} />
			{times > 0 ? (
				<p className={styles.boardNote} data-captain-board-cost="">
					{t("boardCost", times, characters)}
				</p>
			) : null}
		</section>
	);
}

function PostHead({ kind, name }: { readonly kind: PostKind; readonly name: string }) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.postHead}>
			<b data-tone={kind === "warning" || kind === "full" ? "bad" : undefined}>{t("postKind", kind)}</b>
			{name === "" ? "" : ` ${name}`}
		</span>
	);
}

function PostBody({ text, files }: { readonly text: string; readonly files: readonly string[] }) {
	return (
		<>
			{text === "" ? null : <p>{text}</p>}
			{files.length === 0 ? null : <code>{files.join(", ")}</code>}
		</>
	);
}

/** In a crew session's chat: what of the board came after a round of tools. */
export function BoardLine({ posts }: Pick<BoardNewsData, "posts">) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	return (
		<div data-captain-board-news={posts.length}>
			<Button
				aria-expanded={open}
				className={styles.boardNews}
				density="compact"
				hierarchy="tertiary"
				onClick={() => setOpen(!open)}
			>
				<span>{t("boardNews", posts.length)}</span>
				<KeyboardArrowDownIcon />
			</Button>
			{open ? (
				<ul className={styles.posts}>
					{posts.map(({ kind, name, text, files, overlaps }, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: what was said never changes
						<li data-captain-post-kind={kind} key={index}>
							<PostHead kind={kind} name={name} />
							<PostBody files={files} text={text} />
							{overlaps.length === 0 ? null : <p>{t("overlapsYours", overlaps.join(", "))}</p>}
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}

/** The limits a person can choose from. */
const CAPS = [25, 50, 100, 200, 500];

/** Whether the crew has a board, and how much it may post there. */
export function BoardRow({
	cap,
	shown,
	onPick,
	error,
}: {
	readonly cap: number;
	/** The newest one picked, until it is saved. */
	readonly shown: number;
	readonly onPick: ((cap: number) => void) | undefined;
	readonly error: string | undefined;
}) {
	const { t } = useMessages(messages);
	const caps = [...new Set([...CAPS, ...(shown > 0 ? [shown] : [])])].sort((a, b) => a - b);
	return (
		<>
			<RowList>
				<PickRow
					data={{ "data-captain-settings-board": String(cap) }}
					description={t("boardHint")}
					label={t("board")}
					onPick={onPick === undefined ? undefined : (next) => onPick(Number(next))}
					options={[
						{ value: "0", label: t("boardOff") },
						...caps.map((posts) => ({ value: String(posts), label: t("boardCap", posts) })),
					]}
					presentation="dropdown"
					value={String(shown)}
				/>
			</RowList>
			<ErrorLine text={error} />
		</>
	);
}
