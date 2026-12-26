// Charts. Every number is also text: beside its bar, or read off a line by hovering, dragging or the arrow keys.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type PointerEvent, useState } from "react";
import styles from "./genui.module.css";
import { messages } from "./messages.ts";
import { pathOf, scaleOf, share, shownLabels } from "./scale.ts";
import type { ChartPart, Series } from "./spec.ts";

const percent = (value: number) => `${Number(value.toFixed(3))}%`;

export function Chart({ part }: { readonly part: ChartPart }) {
	if (part.kind === "line") return <Lines part={part} />;
	const { series, kind } = part;
	return (
		<div className={styles.chart}>
			{series.length > 1 ? (
				<Key series={series} />
			) : series[0]!.name === "" ? null : (
				<p className={styles.quiet} dir="auto">
					{series[0]!.name}
				</p>
			)}
			{kind === "stacked" ? <Stacked part={part} /> : <Bars part={part} />}
		</div>
	);
}

/** What each colour stands for. */
function Key({ series }: { readonly series: readonly Series[] }) {
	return (
		<ul className={styles.key}>
			{series.map(({ name }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
				<li data-series={at} dir="auto" key={at}>
					<i aria-hidden="true" className={styles.mark} />
					{name}
				</li>
			))}
		</ul>
	);
}

function useAmount(part: ChartPart) {
	const { t } = useMessages(messages);
	return (value: number | null) => (value === null ? t("missing") : t("sum", value, part.unit));
}

function Bars({ part }: { readonly part: ChartPart }) {
	const amount = useAmount(part);
	const { labels, series } = part;
	const all = series.flatMap(({ values }) => values).filter((value) => value !== null);
	const scale = scaleOf(Math.min(...all), Math.max(...all), true);
	const zero = share(scale, 0);
	return (
		<ul className={styles.bars} data-many={series.length > 1 || undefined}>
			{labels.map((label, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a call's labels never change
				<li className={styles.bar} key={at}>
					<span className={styles.barName} dir="auto">
						{label}
					</span>
					<span className={styles.barLines}>
						{series.map(({ name, values }, index) => {
							const value = values[at]!;
							return (
								// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
								<span className={styles.barLine} data-series={index} key={index}>
									<span className={styles.track} style={{ "--zero": percent(zero) } as CSSProperties}>
										{value === null ? null : (
											<i
												data-genui-bar={value}
												style={{
													insetInlineStart: percent(Math.min(zero, share(scale, value))),
													inlineSize: percent(Math.abs(share(scale, value) - zero)),
												}}
											/>
										)}
									</span>
									<span className={value === null ? styles.none : styles.value}>
										{series.length > 1 ? <span className={styles.hidden}>{name}: </span> : null}
										{amount(value)}
									</span>
								</span>
							);
						})}
					</span>
				</li>
			))}
		</ul>
	);
}

/** Parts of a whole: a bar per label, its parts one after the other. */
function Stacked({ part }: { readonly part: ChartPart }) {
	const amount = useAmount(part);
	const { labels, series } = part;
	const totals = labels.map((_, at) => series.reduce((sum, { values }) => sum + (values[at] ?? 0), 0));
	const most = Math.max(...totals) || 1;
	return (
		<ul className={styles.bars}>
			{labels.map((label, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a call's labels never change
				<li className={styles.bar} key={at}>
					<span className={styles.barName} dir="auto">
						{label}
					</span>
					<span className={styles.barLines}>
						<span className={styles.barLine}>
							<span className={styles.stack}>
								{series.map(({ values }, index) => (
									<i
										data-genui-bar={values[at] ?? 0}
										data-series={index}
										// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
										key={index}
										style={{ inlineSize: percent(((values[at] ?? 0) / most) * 100) }}
									/>
								))}
							</span>
							<span className={styles.value}>{amount(totals[at]!)}</span>
						</span>
						<small className={styles.parts}>
							{series.map(({ name, values }, index) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
								<span data-series={index} key={index}>
									<i aria-hidden="true" className={styles.mark} />
									<span className={styles.hidden}>{name}: </span>
									{amount(values[at]!)}
								</span>
							))}
						</small>
					</span>
				</li>
			))}
		</ul>
	);
}

/** With more points their marks would hide the line. */
const MARKED_POINTS = 16;

function Lines({ part }: { readonly part: ChartPart }) {
	const { t } = useMessages(messages);
	const amount = useAmount(part);
	const { labels, series, unit } = part;
	const last = labels.length - 1;
	const [at, setAt] = useState(last);
	const all = series.flatMap(({ values }) => values).filter((value) => value !== null);
	const scale = scaleOf(Math.min(...all), Math.max(...all), false);
	const x = (index: number) => (index / last) * 100;
	const y = (value: number) => 100 - share(scale, value);
	const point = (event: PointerEvent<HTMLInputElement>) => {
		const { left, width } = event.currentTarget.getBoundingClientRect();
		setAt(Math.min(last, Math.max(0, Math.round(((event.clientX - left) / width) * last))));
	};
	const read = series.map(({ name, values }) => [name, amount(values[at]!)].filter(Boolean).join(" "));
	return (
		<div className={styles.chart}>
			<p className={styles.reading}>
				<b dir="auto">{labels[at]}</b>
				{series.map(({ name, values }, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
					<span data-series={index} key={index}>
						<i aria-hidden="true" className={styles.mark} />
						{name === "" ? null : <span className={styles.quiet}>{name} </span>}
						{amount(values[at]!)}
					</span>
				))}
			</p>
			<div className={styles.plot} dir="ltr">
				<div aria-hidden="true" className={styles.ticks}>
					{scale.ticks.map((value) => (
						<span key={value} style={{ insetBlockStart: percent(y(value)) }}>
							{t("tick", value, scale.step)}
						</span>
					))}
					{/* Holds the column as wide as its widest number. */}
					<b>
						{scale.ticks
							.map((value) => t("tick", value, scale.step))
							.reduce((wide, each) => (each.length > wide.length ? each : wide), "")}
					</b>
				</div>
				<div className={styles.plotField}>
					{scale.ticks.map((value) => (
						<i
							className={styles.grid}
							data-zero={value === 0 || undefined}
							key={value}
							style={{ insetBlockStart: percent(y(value)) }}
						/>
					))}
					<svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
						{series.map(({ values }, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a call's series never change
							<path d={pathOf(values, x, y)} data-series={index} key={index} />
						))}
					</svg>
					<i className={styles.cursor} style={{ insetInlineStart: percent(x(at)) }} />
					{series.map(({ values }, index) =>
						values.map((value, place) => {
							const alone =
								value !== null && (values[place - 1] ?? null) === null && (values[place + 1] ?? null) === null;
							return value === null || (place !== at && last >= MARKED_POINTS && !alone) ? null : (
								<i
									className={styles.point}
									data-at={place === at || undefined}
									data-series={index}
									// biome-ignore lint/suspicious/noArrayIndexKey: a call's points never change
									key={`${index}.${place}`}
									style={{ insetInlineStart: percent(x(place)), insetBlockStart: percent(y(value)) }}
								/>
							);
						}),
					)}
					{/* The browser's own slider over the plot: a finger, the arrow keys and a screen reader read every point. */}
					<input
						aria-label={t("point")}
						aria-valuetext={`${labels[at]}: ${read.join(", ")}`}
						className={styles.reader}
						max={last}
						min={0}
						onChange={(event) => setAt(Number(event.target.value))}
						onPointerMove={point}
						step={1}
						type="range"
						value={at}
					/>
				</div>
				<div aria-hidden="true" className={styles.names}>
					{shownLabels(labels.length, 4).map((index) => (
						<span
							data-edge={index === 0 ? "start" : index === last ? "end" : undefined}
							dir="auto"
							key={index}
							style={{ insetInlineStart: percent(x(index)) }}
						>
							{labels[index]}
						</span>
					))}
				</div>
			</div>
			{scale.from > 0 || scale.to < 0 ? <p className={styles.quiet}>{t("startsAt", scale.from, unit)}</p> : null}
		</div>
	);
}
