// What a call passes on, as a person reads it: every field, in its pack's order and words, the ones nobody knows under
// their own names. Several things of a kind stand as a list, each to be opened.
import { Collapsible } from "@earendil-works/elanor-react";
import { CodeText, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useId, useState } from "react";
import { isRecord } from "../json.ts";
import { messages } from "../messages.ts";
import { at, type Card, spoken, visible, type Words } from "../pack.ts";
import type { ConsentInput } from "../requests.ts";
import { Drawn, useWords } from "./drawn.tsx";
import styles from "./styles.module.css";

type Of = { readonly card: Card | undefined };

/** What the thing is called, by the first of its card's names that it has. `words`: for a value the card has words for. */
export function nameOf(value: unknown, card: Card | undefined, words?: (said: Words) => string): string {
	for (const path of card?.names ?? []) {
		const found = at(value, path)[0];
		if (typeof found !== "string" || found.trim() === "") continue;
		const values = card?.fields.find((field) => field.path === path)?.values;
		if (words && values && Object.hasOwn(values, found)) return words(values[found]!);
		return visible(found.replace(/\s+/g, " ").trim());
	}
	return "";
}
const isEmpty = (value: unknown) =>
	value === null ||
	value === undefined ||
	value === "" ||
	(Array.isArray(value) ? value.length === 0 : isRecord(value) && Object.keys(value).length === 0);

/** What fits beside its name. */
const isShort = (value: unknown): boolean =>
	Array.isArray(value) && value.length === 1
		? isShort(value[0])
		: isEmpty(value) ||
			typeof value === "number" ||
			typeof value === "boolean" ||
			(typeof value === "string" && value.length <= 200 && !value.trim().includes("\n"));

/** The one list of things in a call, if that is what it is about. */
export const thingsIn = (args: Readonly<Record<string, unknown>>): readonly unknown[] =>
	Object.values(args).find((value): value is unknown[] => Array.isArray(value) && value.some(isRecord)) ?? [];

export function Fields({
	card,
	path = "",
	value,
}: Of & { readonly path?: string; readonly value: Readonly<Record<string, unknown>> }) {
	const words = useWords();
	const fields = card?.fields ?? [];
	const rows = Object.entries(value).map(([name, inner]) => {
		const { here, place, said } = named(path, name);
		return { ...lone({ here, inner, said }), name, place: place < 0 ? fields.length : place };
	});
	function named(from: string, name: string) {
		// A name with a dot in it can't be told from a path: it has no words of a pack.
		const here = name.includes(".") || from === "?" ? "?" : from === "" ? name : `${from}.${name}`;
		const place = fields.findIndex((field) => field.path === here);
		const label = fields[place]?.label;
		return { here, place, said: label ? words(label) : visible(spoken(name)) };
	}
	/** Something that holds one thing alone stands in one row with it, both names before it. */
	function lone(row: { here: string; inner: unknown; said: string }): typeof row {
		const [only, ...more] = isRecord(row.inner) ? Object.entries(row.inner) : [];
		if (!only || more.length > 0) return row;
		const { here, said } = named(row.here, only[0]);
		return lone({ here, inner: only[1], said: `${row.said} · ${said}` });
	}
	rows.sort((a, b) => a.place - b.place);
	const isMinor = ({ inner, place }: (typeof rows)[number]) => fields[place]?.minor === true && isShort(inner);
	const main = rows.find(({ here }) => card?.names.includes(here));
	const draw = (some: typeof rows, className: string | undefined) =>
		some.length === 0 ? null : (
			<dl className={className}>
				{some.map((row) => (
					<div className={isShort(row.inner) ? undefined : styles.long} data-field={row.name} key={row.name}>
						<dt>{row.said}</dt>
						<dd className={row === main ? styles.main : undefined}>
							<Value card={card} path={row.here} value={row.inner} />
						</dd>
					</div>
				))}
			</dl>
		);
	return (
		<>
			{draw(
				rows.filter((row) => !isMinor(row)),
				styles.fields,
			)}
			{draw(rows.filter(isMinor), styles.minor)}
		</>
	);
}

function Value({ card, path, value }: Of & { readonly path: string; readonly value: unknown }) {
	const { t } = useMessages(messages);
	const words = useWords();
	const field = card?.fields.find((one) => one.path === path);
	if (isEmpty(value)) return <span className={styles.none}>{t("empty")}</span>;
	if (typeof value === "boolean") return t(value ? "yes" : "no");
	if (typeof value === "string") {
		const said = field?.values && Object.hasOwn(field.values, value) ? field.values[value] : undefined;
		if (!said) {
			// Without a service's card, as for a mail's draft, nobody said that the text could be Markdown.
			return <Drawn as={card?.host ? field?.as : "text"} text={value} />;
		}
		return (
			<>
				{words(said)} <span className={styles.none}>({visible(value)})</span>
			</>
		);
	}
	if (Array.isArray(value)) {
		if (value.length === 1) return <Value card={card} path={path} value={value[0]} />;
		return (
			<ul className={value.some(isRecord) ? styles.things : styles.values}>
				{value.map((one, place) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: what a call passes on never changes
					<li key={place}>
						{isRecord(one) ? (
							<Thing card={card} number={place + 1} path={path} value={one} />
						) : (
							<Value card={card} path={path} value={one} />
						)}
					</li>
				))}
			</ul>
		);
	}
	if (isRecord(value)) return <Fields card={card} path={path} value={value} />;
	return String(value);
}

function Thing({
	card,
	number,
	path,
	value,
}: Of & { readonly number: number; readonly path: string; readonly value: Record<string, unknown> }) {
	const { t } = useMessages(messages);
	return (
		<Collapsible.Root>
			<Collapsible.Trigger className={styles.thing}>
				<span className={styles.thingName}>{nameOf(value, card) || t("item", number)}</span>
				<ExpandMoreIcon />
			</Collapsible.Trigger>
			<Collapsible.Panel className={styles.thingOpen}>
				<Fields card={card} path={path} value={value} />
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** The call as it goes out, to the letter, under its button and the ones that answer (`children`). */
export function Exact({ call, children }: { readonly call: ConsentInput; readonly children?: ReactNode }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const id = useId();
	// What can't be seen is written as JSON writes it.
	const code = () =>
		JSON.stringify(call.arguments, null, 2).replace(/[^\P{C}\n]|\p{Zl}|\p{Zp}/gu, (one) =>
			one
				.split("")
				.map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
				.join(""),
		);
	return (
		<div>
			<div className={styles.actions}>
				<button
					aria-controls={open ? id : undefined}
					aria-expanded={open}
					className={styles.advanced}
					onClick={() => setOpen(!open)}
					type="button"
				>
					{t("details")} <ExpandMoreIcon />
				</button>
				{children ? <div className={styles.actions}>{children}</div> : null}
			</div>
			{open ? (
				<div className={styles.exactly} id={id}>
					<p className={styles.quiet}>{[call.tool, call.card?.host ?? call.host].filter(Boolean).join(" · ")}</p>
					<pre className={styles.exact}>
						<CodeText code={code()} language="json" />
					</pre>
				</div>
			) : null}
		</div>
	);
}
