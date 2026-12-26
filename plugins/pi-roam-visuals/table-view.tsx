// The comparison, and the plain table for data that can't be drawn.

import { Table } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import type { Compare, Table as PlainTable, Why } from "./visual.ts";
import styles from "./visuals.module.css";

function Cell({ value }: { readonly value: string | null }) {
	const { t } = useMessages(messages);
	return value === null ? <span className={styles.missing}>{t("missing")}</span> : <span dir="auto">{value}</span>;
}

/** More options than this leave each column too thin for words, in the widest chat too: they are stacked at any width. */
const SIDE_BY_SIDE = 3;

/**
 * One table for everyone: in a narrow chat each criterion becomes a heading over its options (`visuals.module.css`). The
 * roles are said because a table laid out as blocks loses its own.
 */
export function CompareView({ compare: { options, pick, rows } }: { readonly compare: Compare }) {
	const { t } = useMessages(messages);
	return (
		<div className={options.length > SIDE_BY_SIDE ? styles.stacked : undefined}>
			<Table.Root className={styles.compare} role="table">
				<Table.Head role="rowgroup">
					<Table.Row role="row">
						<Table.Cell role="cell" />
						{options.map((option, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a call's options never change
							<Table.HeaderCell data-pick={at === pick || undefined} key={at} role="columnheader" scope="col">
								<span dir="auto">{option}</span>
								{at === pick ? <small>{t("recommended")}</small> : null}
							</Table.HeaderCell>
						))}
					</Table.Row>
				</Table.Head>
				<Table.Body role="rowgroup">
					{rows.map((row, line) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's rows never change
						<Table.Row key={line} role="row">
							<Table.HeaderCell dir="auto" role="rowheader" scope="row">
								{row.name}
							</Table.HeaderCell>
							{row.cells.map((value, at) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a call's cells never change
								<Table.Cell data-pick={at === pick || undefined} key={at} role="cell">
									<span aria-hidden="true" className={styles.option} dir="auto">
										{options[at]}
									</span>
									<Cell value={value} />
								</Table.Cell>
							))}
						</Table.Row>
					))}
				</Table.Body>
			</Table.Root>
		</div>
	);
}

const WHY = {
	mismatch: "mismatch",
	"not-numbers": "notNumbers",
	"too-many": "tooMany",
	"bad-steps": "badSteps",
	nothing: "nothing",
} as const satisfies { readonly [why in Why]: string };

export function TableView({ table }: { readonly table: PlainTable }) {
	const { t } = useMessages(messages);
	const head = table.flow
		? [t("step"), t("stepText"), ...(table.rows[0]?.length === 4 ? [t("stepNote")] : []), t("stepLeadsTo")]
		: table.head;
	return (
		<>
			{table.rows.length === 0 ? null : (
				// Focusable, so a wide table scrolls by keyboard.
				<Table.Container aria-label={table.title} role="region" tabIndex={0}>
					<Table.Root className={styles.plain}>
						{head.length === 0 ? null : (
							<Table.Head>
								<Table.Row>
									{head.map((name, at) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: a call's columns never change
										<Table.HeaderCell dir="auto" key={at} scope="col">
											{name}
										</Table.HeaderCell>
									))}
								</Table.Row>
							</Table.Head>
						)}
						<Table.Body>
							{table.rows.map(([name, ...cells], at) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a call's rows never change
								<Table.Row key={at}>
									<Table.HeaderCell dir="auto" scope="row">
										{name}
									</Table.HeaderCell>
									{cells.map((value, column) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: a call's cells never change
										<Table.Cell key={column}>
											<Cell value={value} />
										</Table.Cell>
									))}
								</Table.Row>
							))}
						</Table.Body>
					</Table.Root>
				</Table.Container>
			)}
			{table.moreRows > 0 ? <p className={styles.quiet}>{t("moreRows", table.moreRows)}</p> : null}
			{table.moreColumns > 0 ? <p className={styles.quiet}>{t("moreColumns", table.moreColumns)}</p> : null}
			<p className={styles.quiet}>{t(WHY[table.why])}</p>
		</>
	);
}
