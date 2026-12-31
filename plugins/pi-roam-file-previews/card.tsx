// One file's card: its picture, its first lines, or its icon, name and size. Its size on the page comes from its name
// and never changes as it loads.

import { type WorkspaceId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { DescriptionIcon, ImageIcon, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useEffectEvent, useMemo, useState } from "react";
import styles from "./file-previews.module.css";
import { lookOf } from "./kinds.ts";
import { messages } from "./messages.ts";
import type { Fit } from "./pictures.ts";
import { inTurn, machineSource, read, type Shown, type Source } from "./read.ts";
import type { FileSubject } from "./subject.ts";
import { lengthOf } from "./videos.ts";

const NO_READ = [] as const;

/** How far outside the screen a card counts as on it, so it is there when it comes. */
const NEAR = "300px";

/** Whether `element` is on the screen, or near. */
export function useOnScreen(element: RefObject<Element | null>): boolean {
	const [on, setOn] = useState(false);
	useEffect(() => {
		const watched = element.current;
		if (watched === null) return;
		// `scrollMargin` is the margin inside a scrolling list; a browser without it loads a card as it comes into sight.
		const near = { rootMargin: NEAR, scrollMargin: NEAR };
		const observer = new IntersectionObserver((seen) => setOn(seen.at(-1)?.isIntersecting === true), near);
		observer.observe(watched);
		return () => observer.disconnect();
	}, [element]);
	return on;
}

/** What a card has to show: `undefined` while it loads, else what was read, or in words why it wasn't. */
export type Told = Shown | { readonly kind: "refused"; readonly why: string } | undefined;

/** `source` read while `on`; its picture is let go of while not. */
export function useShown(source: Source | undefined, name: string, fit: Fit, on: boolean): Told {
	const action = useAction();
	const [told, setTold] = useState<{ readonly source: Source; readonly told: Told }>();
	const now = told !== undefined && told.source === source ? told.told : undefined;
	const ask = useEffectEvent(action.overlap);
	const enough = useEffectEvent(() => now?.kind === "text" || (now?.kind === "plain" && now.why === undefined));
	useEffect(() => {
		if (!on || source === undefined || enough()) return;
		const ended = new AbortController();
		let drop: (() => void) | undefined;
		void ask((ctx) => {
			const until = withAbortSignal(ended.signal, ctx);
			return inTurn(until, () => read(source, name, fit, until));
		}).then((answer) => {
			if (answer.kind === "failed") {
				if (!ended.signal.aborted) setTold({ source, told: { kind: "refused", why: answer.error } });
				return;
			}
			if (ended.signal.aborted) return answer.value.drop?.();
			drop = answer.value.drop;
			setTold({ source, told: answer.value.shown });
		});
		return () => {
			ended.abort();
			if (drop === undefined) return;
			drop();
			// Its place keeps its shape.
			setTold((was) => (was?.told?.kind === "picture" ? { source, told: { ...was.told, url: undefined } } : was));
		};
	}, [on, source, name, fit]);
	return now;
}

/** The source of the file `subject` names, as this person reaches it from `workspace`; asked for once `on`. */
export function useMachineSource(workspace: WorkspaceId, subject: FileSubject | undefined, on: boolean) {
	const [asked, setAsked] = useState(false);
	if (on && !asked) setAsked(true);
	const machine = subject?.machine;
	const path = subject?.path;
	const hold = useHeld(Files, asked && machine !== undefined ? { workspace, machine } : undefined, NO_READ);
	const access = hold.kind === "ready" ? hold.held.plain : undefined;
	const source = useMemo(
		() =>
			access === undefined || path === undefined
				? undefined
				: machineSource(access, `${workspace} ${machine}`, path),
		[access, workspace, machine, path],
	);
	const refused = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? (hold.why ?? "") : undefined;
	return { source, refused };
}

/** What a card says under its name, and a screen reader after it. */
export function useAbout(told: Told): string {
	const { t } = useMessages(messages);
	if (told === undefined) return t("loading");
	if (told.kind === "refused") return told.why === "" ? t("noAccess") : told.why;
	const size = t("size", told.size);
	if (told.kind === "picture" && told.seconds !== undefined) return `${size} · ${t("long", lengthOf(told.seconds))}`;
	if (told.kind !== "plain") return size;
	if (told.why === "noFile" || told.why === "notLoaded") return t(told.why);
	if (told.why !== undefined) return `${size} · ${t(told.why)}`;
	return told.pages === undefined ? size : `${size} · ${t("pages", told.pages)}`;
}

/** The card's inside. `about`: what it says under the name; `failed`: that is why it didn't upload. */
export function CardFace(props: {
	readonly name: string;
	readonly told: Told;
	readonly about: string;
	readonly failed?: boolean;
}) {
	const { name, told, about, failed = false } = props;
	const look = lookOf(name);
	if (!failed && told?.kind === "picture")
		return told.url === undefined ? null : (
			<>
				{/* Its name is its card's. */}
				<img
					alt=""
					className={styles.picture}
					draggable={false}
					height={told.height}
					src={told.url}
					width={told.width}
				/>
				{look === "video" ? (
					<>
						<span className={styles.play} data-file-preview-video="">
							<svg aria-hidden="true" viewBox="0 0 24 24">
								<path d="M8 5v14l11-7z" />
							</svg>
						</span>
						{told.seconds === undefined ? null : <span className={styles.length}>{lengthOf(told.seconds)}</span>}
					</>
				) : null}
			</>
		);
	// A picture still loading is an empty place, not a card that turns into one.
	if (!failed && told === undefined && (look === "picture" || look === "video")) return null;
	if (!failed && told?.kind === "text")
		return (
			<span className={styles.text}>
				<span className={styles.lines}>{told.lines.join("\n")}</span>
				<span className={styles.foot}>
					<span className={styles.name}>{name}</span>
					<span className={styles.about}>{about}</span>
				</span>
			</span>
		);
	const Icon = look === "picture" ? ImageIcon : DescriptionIcon;
	return (
		<span className={styles.plain} data-failed={failed ? "" : undefined}>
			<span className={styles.icon}>
				<Icon />
			</span>
			<span className={styles.words}>
				<span className={styles.name}>{name}</span>
				<span className={styles.about}>{about}</span>
			</span>
		</span>
	);
}
