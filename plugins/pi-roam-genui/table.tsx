// A table people work with: sorted by a press on a column's name, filtered once it is long, and with rows to tick where
// the agent gave a button for them.

import { Button, Checkbox, Input, Table } from "@earendil-works/elanor-react";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { ArrowDownwardIcon, ArrowUpwardIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useMemo, useState } from "react";
import { Foot, useAnswer } from "./asking.tsx";
import styles from "./genui.module.css";
import { useDrawing, useKept } from "./kept.ts";
import { messages } from "./messages.ts";
import type { Cell, Column, TablePart } from "./spec.ts";
import { Dot } from "./tone.tsx";

/** Rows shown before "Show all", and from how many on a table has a filter. */
const FIRST_ROWS = 10;
const FILTERED_ROWS = 12;

/** A cell of so many letters never wraps. */
const SHORT = 24;

type View = { column: number; down: boolean; all: boolean };
const UNSORTED: View = { column: -1, down: false, all: false };

const readView = (value: JsonValue): View | undefined => {
	const { column, down, all } = (value ?? {}) as Partial<View>;
	return typeof column === "number" ? { column, down: down === true, all: all === true } : undefined;
};

/** `rows`' indexes in the order of `column`; an empty cell comes last either way. */
export function sorted(
	rows: TablePart["rows"],
	columns: readonly Column[],
	column: number,
	down: boolean,
): readonly number[] {
	const order = rows.map((_, at) => at);
	const by = columns[column];
	if (by === undefined) return order;
	const words = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
	return order.sort((a, b) => {
		const [one, other] = [rows[a]![column]!, rows[b]![column]!];
		if (one.text === "" || other.text === "") return Number(one.text === "") - Number(other.text === "");
		const difference = by.numeric ? one.value! - other.value! : words.compare(one.text, other.text);
		return down ? -difference : difference;
	});
}

export function DataTable({ part }: { readonly part: TablePart }) {
	const { t } = useMessages(messages);
	const { title } = useDrawing();
	const { columns, rows, send } = part;
	const [view, setView] = useKept<View>(part, UNSORTED, readView);
	const [filter, setFilter] = useState("");
	const answer = useAnswer<number[]>(part, [], (value) =>
		Array.isArray(value)
			? (value.filter((at) => typeof at === "number" && rows[at] !== undefined) as number[])
			: undefined,
	);
	const ticked = answer.value;
	const id = useId();
	const order = useMemo(() => sorted(rows, columns, view.column, view.down), [rows, columns, view.column, view.down]);
	const words = filter.trim().toLowerCase();
	const found =
		words === "" ? order : order.filter((at) => rows[at]!.some(({ text }) => text.toLowerCase().includes(words)));
	const shown = view.all || words !== "" ? found : found.slice(0, FIRST_ROWS);
	const largest = columns.map((_, column) => Math.max(...rows.map((row) => row[column]!.value ?? 0)));
	const nameOf = (at: number) => rows[at]!.find(({ text }) => text !== "")?.text ?? `${at + 1}`;
	const headed = columns.some(({ name }) => name !== "");

	const press = (column: number) =>
		// Up, down, then as the agent gave it. Numbers start with the largest: what one mostly looks for.
		setView({
			...view,
			...(view.column !== column
				? { column, down: columns[column]!.numeric }
				: view.down === columns[column]!.numeric
					? { down: !view.down }
					: { column: -1, down: false }),
		});

	return (
		<section>
			{part.instead ? <p className={styles.quiet}>{t("chartAsTable")}</p> : null}
			{rows.length < FILTERED_ROWS ? null : (
				<Input
					aria-label={t("filter")}
					className={styles.filter ?? ""}
					onValueChange={setFilter}
					placeholder={t("filter")}
					value={filter}
				/>
			)}
			<Table.Container
				aria-label={title || t("table")}
				className={styles.tableBox}
				fade
				role="region"
				// It scrolls by keyboard.
				tabIndex={0}
			>
				<Table.Root className={styles.table}>
					{headed ? (
						<Table.Head>
							<Table.Row>
								{send === "" ? null : (
									<Table.Cell className={styles.tick}>
										<span className={styles.hidden}>{t("ticked")}</span>
									</Table.Cell>
								)}
								{columns.map((column, at) => {
									const by = view.column === at;
									return (
										<Table.HeaderCell
											align={column.numeric ? "end" : "start"}
											aria-sort={by ? (view.down ? "descending" : "ascending") : undefined}
											// biome-ignore lint/suspicious/noArrayIndexKey: a call's columns never change
											key={at}
											scope="col"
										>
											{column.name === "" ? null : rows.length < 2 ? (
												<span dir="auto">{column.name}</span>
											) : (
												<button
													className={styles.sort}
													data-by={by || undefined}
													onClick={() => press(at)}
													type="button"
												>
													<span dir="auto">{column.name}</span>
													{by && view.down ? (
														<ArrowDownwardIcon aria-hidden />
													) : (
														<ArrowUpwardIcon aria-hidden />
													)}
												</button>
											)}
										</Table.HeaderCell>
									);
								})}
							</Table.Row>
						</Table.Head>
					) : null}
					<Table.Body>
						{shown.map((at) => (
							<Table.Row data-ticked={ticked.includes(at) || undefined} key={at}>
								{send === "" ? null : (
									<Table.Cell className={styles.tick}>
										<Checkbox.Root
											aria-labelledby={`${id}-${at}`}
											checked={ticked.includes(at)}
											disabled={answer.sent}
											onCheckedChange={(on) =>
												answer.set(
													on
														? [...ticked, at].sort((a, b) => a - b)
														: ticked.filter((each) => each !== at),
												)
											}
										>
											<Checkbox.Indicator />
										</Checkbox.Root>
									</Table.Cell>
								)}
								{columns.map((column, place) => {
									const cell = rows[at]![place]!;
									return place === 0 ? (
										<Table.HeaderCell
											align={column.numeric ? "end" : "start"}
											className={styles.rowName}
											id={`${id}-${at}`}
											// biome-ignore lint/suspicious/noArrayIndexKey: a call's columns never change
											key={place}
											scope="row"
										>
											<CellText cell={cell} column={column} largest={largest[place]!} />
										</Table.HeaderCell>
									) : (
										// biome-ignore lint/suspicious/noArrayIndexKey: a call's columns never change
										<Table.Cell align={column.numeric ? "end" : "start"} key={place}>
											<CellText cell={cell} column={column} largest={largest[place]!} />
										</Table.Cell>
									);
								})}
							</Table.Row>
						))}
					</Table.Body>
				</Table.Root>
			</Table.Container>
			<div className={styles.tableFoot}>
				<output>
					{words === "" ? "" : t("found", found.length)}
					{part.more > 0 ? ` ${t("moreRows", part.more)}` : ""}
				</output>
				{found.length > FIRST_ROWS && words === "" ? (
					<Button density="compact" hierarchy="tertiary" onClick={() => setView({ ...view, all: !view.all })}>
						{view.all ? t("showFewer") : t("showAll", rows.length)}
					</Button>
				) : null}
			</div>
			{send === "" ? null : (
				<Foot
					label={ticked.length === 0 ? send : t("withCount", send, ticked.length)}
					missing={ticked.length === 0 ? t("tickSome") : undefined}
					onSent={answer.setSent}
					said={() => [{ label: "", value: ticked.map(nameOf) }]}
					sent={answer.sent}
					words={send}
				/>
			)}
		</section>
	);
}

function CellText({
	cell,
	column,
	largest,
}: {
	readonly cell: Cell;
	readonly column: Column;
	readonly largest: number;
}) {
	const { t } = useMessages(messages);
	if (cell.text === "") return <span className={styles.none}>–</span>;
	const text = cell.number ? t("number", cell.value!, column.decimals) : cell.text;
	return (
		<span className={column.bar ? styles.barCell : cell.text.length <= SHORT ? styles.short : undefined}>
			{cell.tone === undefined ? null : <Dot tone={cell.tone} />}
			<span dir="auto">{text}</span>
			{column.bar ? (
				<span aria-hidden="true" className={styles.cellBar}>
					<i style={{ inlineSize: `${largest === 0 ? 0 : (cell.value! / largest) * 100}%` }} />
				</span>
			) : null}
		</span>
	);
}
