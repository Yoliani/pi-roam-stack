// Bars and lines. The drawing is hidden from screen readers, which get a summary and the data as a table instead.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import { alone, barScale, lineScale, namedLabels, pathOf, type Scale, share, spread } from "./geometry.ts";
import { messages } from "./messages.ts";
import type { Chart } from "./visual.ts";
import styles from "./visuals.module.css";

const percent = (value: number) => `${Number(value.toFixed(3))}%`;

/** How `chart` writes its values: with its unit, as exactly as its scale asks. */
function useAmount(chart: Chart, { from, to }: Scale) {
	const { t } = useMessages(messages);
	return (value: number | null, unit = chart.unit) =>
		value === null ? t("missing") : t("amount", value, unit, to - from);
}

function DataTable({ chart, scale }: { readonly chart: Chart; readonly scale: Scale }) {
	const { t } = useMessages(messages);
	const amount = useAmount(chart, scale);
	const found = chart.series.flatMap(({ name, values }) =>
		values.flatMap((value, at) =>
			value === null ? [] : [{ value, name: [chart.labels[at], name].filter(Boolean).join(", ") }],
		),
	);
	const low = found.reduce((least, each) => (each.value < least.value ? each : least));
	const high = found.reduce((most, each) => (each.value > most.value ? each : most));
	const said = (each: typeof low) => `${each.name}, ${amount(each.value)}`;
	return (
		<div className={styles.hidden}>
			<p>{t("range", chart.kind, said(low), said(high))}</p>
			<table>
				<thead>
					<tr>
						<td />
						{chart.series.map((each, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
							<th key={at} scope="col">
								{each.name || chart.title}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{chart.labels.map((label, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's labels never change
						<tr key={at}>
							<th scope="row">{label}</th>
							{chart.series.map((each, series) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
								<td key={series}>{amount(each.values[at]!)}</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** A row per bar: its name, its number, then the bar, all from one zero line. Several series: a group per label. */
export function BarsView({ chart }: { readonly chart: Chart }) {
	const scale = barScale(chart);
	const amount = useAmount(chart, scale);
	const zero = share(scale, 0);
	const many = chart.series.length > 1;
	const bar = (key: number, name: string, series: number, value: number | null) => (
		<div className={styles.bar} data-series={series} key={key}>
			<span className={styles.barName} dir="auto">
				{name}
			</span>
			<span className={value === null ? styles.missing : styles.value}>{amount(value)}</span>
			<div className={styles.track} style={{ "--zero": percent(zero) } as CSSProperties}>
				{value === null ? null : (
					<div
						className={styles.fill}
						data-below={value < 0 || undefined}
						data-visual-bar={value}
						style={{
							insetInlineStart: percent(Math.min(zero, share(scale, value))),
							inlineSize: percent(Math.abs(share(scale, value) - zero)),
						}}
					/>
				)}
			</div>
		</div>
	);
	return (
		<>
			<div aria-hidden="true" className={styles.bars} data-many={many || undefined}>
				{chart.labels.map((label, at) =>
					many ? (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's labels never change
						<div className={styles.group} key={at}>
							<span className={styles.groupName} dir="auto">
								{label}
							</span>
							{chart.series.map((each, series) => bar(series, each.name, series, each.values[at]!))}
						</div>
					) : (
						bar(at, label, 0, chart.series[0]!.values[at]!)
					),
				)}
			</div>
			<DataTable chart={chart} scale={scale} />
		</>
	);
}

/** The plot's height and a label's at a line's end, in px. */
const PLOT = 200;
const END_LABEL = 20;
/** Longer names don't fit beside a phone's plot: they go above it. */
const NAME_FITS = 12;
/** With more points their marks would hide the line. */
const MARKED_POINTS = 16;

export function LineView({ chart }: { readonly chart: Chart }) {
	const { t } = useMessages(messages);
	const scale = lineScale(chart);
	const amount = useAmount(chart, scale);
	const last = chart.labels.length - 1;
	const x = (at: number) => (at / last) * 100;
	const y = (value: number) => 100 - share(scale, value);
	const largest = Math.max(Math.abs(scale.from), Math.abs(scale.to));
	const ticks = scale.ticks.map((value) => ({ value, words: t("tick", value, scale.step, largest) }));
	const many = chart.series.length > 1;
	const above = chart.series.some(({ name }) => name.length > NAME_FITS);
	// A series that stops early keeps its label where it stopped, saying that its last value is missing.
	const ends = spread(
		chart.series.map(({ values }) => (y(values.findLast((value) => value !== null) ?? scale.from) / 100) * PLOT),
		END_LABEL,
		PLOT,
	);
	const missing = chart.series.flatMap(({ values }) => values).filter((value) => value === null).length;
	const caveats = [
		...(scale.from > 0 || scale.to < 0 ? [t("startsAt", amount(scale.from))] : []),
		...(missing > 0 ? [t("gaps", missing)] : []),
	];
	const mark = <i className={styles.mark} />;
	return (
		<>
			{many && above ? (
				<ul aria-hidden="true" className={styles.key}>
					{chart.series.map(({ name }, series) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
						<li data-series={series} dir="auto" key={series}>
							{mark}
							{name}
						</li>
					))}
				</ul>
			) : null}
			{chart.unit === "" ? null : (
				<p aria-hidden="true" className={styles.unit}>
					{chart.unit}
				</p>
			)}
			<div aria-hidden="true" className={styles.plot} dir="ltr">
				<div className={styles.ticks}>
					{ticks.map(({ value, words }) => (
						<span key={value} style={{ insetBlockStart: percent(y(value)) }}>
							{words}
						</span>
					))}
					{/* Holds the column as wide as its widest number. */}
					<b>{ticks.reduce((wide, { words }) => (words.length > wide.length ? words : wide), "")}</b>
				</div>
				<div className={styles.field} style={{ blockSize: PLOT }}>
					{ticks.map(({ value }) => (
						<i
							className={styles.grid}
							data-zero={value === 0 || undefined}
							key={value}
							style={{ insetBlockStart: percent(y(value)) }}
						/>
					))}
					<svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
						{chart.series.map(({ values }, series) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
							<path d={pathOf(values, x, y)} data-series={series} key={series} />
						))}
					</svg>
					{chart.series.map(({ values }, series) =>
						values.map((value, at) =>
							value === null || (last >= MARKED_POINTS && at !== last && !alone(values, at)) ? null : (
								<span
									className={styles.point}
									data-series={series}
									// biome-ignore lint/suspicious/noArrayIndexKey: a call's points never change
									key={`${series}.${at}`}
									style={{ insetInlineStart: percent(x(at)), insetBlockStart: percent(y(value)) }}
								>
									{mark}
								</span>
							),
						),
					)}
					{chart.labels.map((label, at) => (
						// The values under a mouse; the table has them for screen readers.
						<span
							className={styles.reading}
							// biome-ignore lint/suspicious/noArrayIndexKey: a call's labels never change
							key={at}
							style={{
								insetInlineStart: percent(x(Math.max(0, at - 0.5))),
								insetInlineEnd: percent(100 - x(Math.min(last, at + 0.5))),
							}}
							title={[
								label,
								...chart.series.map((each) => `${each.name} ${amount(each.values[at]!)}`.trim()),
							].join("\n")}
						/>
					))}
				</div>
				<div className={styles.ends}>
					{chart.series.map(({ name, values }, series) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
						<span data-series={series} key={series} style={{ insetBlockStart: ends[series] }}>
							{many ? mark : null}
							{many && !above ? name : null}
							<small>{amount(values[last]!, "")}</small>
						</span>
					))}
				</div>
				<div className={styles.names}>
					{namedLabels(chart.labels).map((at) => (
						<span
							data-edge={at === 0 ? "start" : at === last ? "end" : undefined}
							dir="auto"
							key={at}
							style={{ insetInlineStart: percent(x(at)) }}
						>
							{chart.labels[at]}
						</span>
					))}
				</div>
			</div>
			{caveats.length === 0 ? null : <p className={styles.quiet}>{caveats.join(" ")}</p>}
			<DataTable chart={chart} scale={scale} />
		</>
	);
}
