// Texts by others, drawn so that nothing in them is lost: Markdown only where every word of it shows, addresses beside
// their links, no picture loaded, and characters that hide or turn text around in sight.
import { parse } from "@earendil-works/elanor-markdown/core";
import {
	Markdown,
	type MarkdownComponents,
	type MarkdownImageProps,
	type MarkdownLinkProps,
} from "@earendil-works/elanor-markdown/react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { messages } from "../messages.ts";
import { type As, visible, type Words } from "../pack.ts";
import styles from "./styles.module.css";

/** Words in the reader's language, else as they are. */
export function useWords() {
	const { t } = useMessages(messages);
	const language = t("language");
	return (words: Words) =>
		visible((language === "de" ? words.de : language === "es" ? words.es : undefined) ?? words.en);
}

const MARKS = /^(#{1,6} |[-*+] |\d+[.)] |> |```|\|.*\|)|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\n]+\)/m;
/** Formatting Markdown draws instead of showing. */
const DRAWN =
	/<\/?(b|strong|i|em|s|strike|del|kbd|sub|sup|u|mark|small|code|br)\s*\/?>|^[ \t]*(?:[-*+>][ \t]+)*\d+[.)](?=\s)/gim;

const count = (text: string) => {
	const words = new Map<string, number>();
	for (const [word] of text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) words.set(word, (words.get(word) ?? 0) + 1);
	return words;
};
/** What a node shows: its texts, and for links and pictures their addresses, which stand beside them here. */
function shownOf(node: unknown): string {
	if (typeof node !== "object" || node === null) return typeof node === "string" ? node : "";
	if (Array.isArray(node)) return node.map(shownOf).join(" ");
	return Object.entries(node)
		.flatMap(([name, value]) =>
			name === "type" || name === "kind" ? [] : [shownOf(value), name === "checked" && value === true ? "x" : ""],
		)
		.join(" ");
}
/** Whether every word of `text` is still there once it is drawn: a hidden one would go out unseen. */
export function keepsAll(text: string): boolean {
	let nodes: unknown;
	try {
		nodes = parse(text);
	} catch {
		return false;
	}
	const drawn = count(shownOf(nodes));
	return [...count(text.replace(DRAWN, " "))].every(([word, times]) => (drawn.get(word) ?? 0) >= times);
}

const bare = (address: string) => address.replace(/^(https?:\/\/|mailto:)/, "").replace(/\/$/, "");
/** What a link says, `""` where more than words is in it. */
const textIn = (children: ReactNode): string =>
	Array.isArray(children) ? children.map(textIn).join("") : typeof children === "string" ? children : "";

function LinkShown({ children, target, title }: MarkdownLinkProps) {
	const said = title ? ` (${title})` : "";
	if (target.kind !== "web")
		return (
			<span>
				{children} <span className={styles.target}>{`${target.raw}${said}`}</span>
			</span>
		);
	return (
		<span>
			<a className={styles.inText} href={target.href} rel="noopener noreferrer" target="_blank">
				{children}
			</a>
			{bare(textIn(children)) === bare(target.href) && said === "" ? null : (
				<span className={styles.target}>{` ${target.href}${said}`}</span>
			)}
		</span>
	);
}
/** A picture as its address: nothing is asked of anybody by showing it. */
function ImageShown({ alt, src, title }: MarkdownImageProps) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.target}>{`${t("picture")}: ${[alt, title].filter(Boolean).join(" · ")} ${src}`}</span>
	);
}
export const COMPONENTS: Partial<MarkdownComponents> = {
	link: LinkShown,
	image: ImageShown,
	images: ({ children }) => children,
};

const MOST_CHARACTERS = 600;
const MOST_LINES = 10;

/** One text, whole. A long one is folded, says how long it is, and opens in place; code never is, since a yes to it runs it. `row`: in a table, a day is enough. */
export function Drawn({
	as,
	row = false,
	text: raw,
}: {
	readonly as?: As | undefined;
	readonly row?: boolean;
	readonly text: string;
}) {
	const { number, t } = useDrawnTexts();
	const [open, setOpen] = useState(false);
	const text = useMemo(() => visible(raw), [raw]);
	const marked = as === "markdown" || (as === undefined && MARKS.test(text));
	const draws = useMemo(() => marked && keepsAll(text), [marked, text]);
	if (as === "date" && /^\d{4}-\d{2}-\d{2}/.test(text)) {
		const at = new Date(text);
		if (!Number.isNaN(at.getTime())) {
			const day = text.length === 10;
			return new Intl.DateTimeFormat(t("language"), {
				dateStyle: row ? "medium" : "long",
				...(day ? { timeZone: "UTC" } : row ? {} : { timeStyle: "short" }),
			}).format(at);
		}
	}
	if ((as === "number" || as === "amount") && /^-?\d{1,15}(\.\d+)?$/.test(text))
		return new Intl.NumberFormat(t("language"), {
			minimumFractionDigits: as === "amount" ? 2 : 0,
			maximumFractionDigits: Math.max(as === "amount" ? 2 : 0, text.split(".")[1]?.replace(/0+$/, "").length ?? 0),
		}).format(Number(text));
	if (/^https:\/\/\S+$/.test(text))
		return (
			<a className={styles.inText} href={text} rel="noopener noreferrer" target="_blank">
				{text}
			</a>
		);
	const whole = draws ? (
		<div className={styles.drawn}>
			<Markdown breaks components={COMPONENTS} text={text} />
		</div>
	) : (
		<div className={as === "code" ? styles.code : styles.plainText}>{text}</div>
	);
	if (as === "code" || (text.length <= MOST_CHARACTERS && text.split("\n").length <= MOST_LINES)) return whole;
	return (
		<div>
			<div className={open ? undefined : styles.folded}>{whole}</div>
			<button aria-expanded={open} className={styles.textButton} onClick={() => setOpen(!open)} type="button">
				{open ? t("showLess") : t("showWhole", number(text.length))}
			</button>
		</div>
	);
}
function useDrawnTexts() {
	const { t } = useMessages(messages);
	return { t, number: (value: number) => new Intl.NumberFormat(t("language")).format(value) };
}
