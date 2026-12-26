// The parts that show, and those that hold others. Each is drawn on its own: one that fails shows its content as lines.

import { Diagram, imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Collapsible, Meter, Tabs } from "@earendil-works/elanor-react";
import { reportError } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	CloseIcon,
	ErrorIcon,
	ExpandMoreIcon,
	InfoIcon,
	useMessages,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { Component, type ReactNode } from "react";
import { Chart } from "./chart.tsx";
import styles from "./genui.module.css";
import { Actions, Choices, Form, Quiz } from "./inputs.tsx";
import { useDrawing, useKept } from "./kept.ts";
import { messages } from "./messages.ts";
import {
	type FoldPart,
	linesOf,
	type NoticePart,
	type Part,
	type PlainPart,
	type ProgressPart,
	type StatsPart,
	type StepsPart,
	type TabsPart,
} from "./spec.ts";
import { DataTable } from "./table.tsx";
import { Dot } from "./tone.tsx";

export function Parts({ items }: { readonly items: readonly Part[] }) {
	return items.map((part) => (
		<div className={styles.part} data-genui-part={part.type} key={part.at}>
			<Guard part={part}>
				<One part={part} />
			</Guard>
		</div>
	));
}

function One({ part }: { readonly part: Part }) {
	switch (part.type) {
		case "text":
			return <Text text={part.text} />;
		case "stats":
			return <Stats part={part} />;
		case "table":
			return <DataTable part={part} />;
		case "chart":
			return <Chart part={part} />;
		case "progress":
			return <Progress part={part} />;
		case "steps":
			return <Steps part={part} />;
		case "notice":
			return <Notice part={part} />;
		case "diagram":
			return <Drawn code={part.code} />;
		case "columns":
			return (
				<div className={styles.columns} data-count={part.columns.length}>
					{part.columns.map((items, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's columns never change
						<div className={styles.column} key={at}>
							<Parts items={items} />
						</div>
					))}
				</div>
			);
		case "tabs":
			return <TabbedParts part={part} />;
		case "fold":
			return <Fold part={part} />;
		case "choices":
			return <Choices part={part} />;
		case "form":
			return <Form part={part} />;
		case "actions":
			return <Actions part={part} />;
		case "quiz":
			return <Quiz part={part} />;
		case "plain":
			return <Plain lines={part.lines} why={part.why} />;
	}
}

/** A part whose drawing threw shows what it holds instead. */
class Guard extends Component<{ readonly part: Part; readonly children: ReactNode }, { readonly failed: boolean }> {
	override state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	override componentDidCatch(error: unknown) {
		reportError(`genui: drawing a ${this.props.part.type}`, error);
	}
	override render() {
		const { at: _at, type: _type, ...held } = this.props.part;
		return this.state.failed ? <Plain lines={linesOf(held)} why="failed" /> : this.props.children;
	}
}

/** What couldn't be drawn, as lines. */
function Plain({ lines, why }: { readonly lines: PlainPart["lines"]; readonly why: PlainPart["why"] | "failed" }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.plain} data-genui-plain={why}>
			<p className={styles.quiet}>{t(why === "too-deep" ? "tooDeep" : "notDrawn")}</p>
			{lines.map(({ depth, text }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a call's lines never change
				<p dir="auto" key={at} style={{ paddingInlineStart: `${depth}em` }}>
					{text}
				</p>
			))}
		</div>
	);
}

/** Markdown as an answer draws it: HTML stays text and a picture is a link, so nothing loads from elsewhere. */
export const Text = ({ text }: { readonly text: string }) => (
	<div className={styles.text}>
		<Markdown breaks components={imageLinks} text={text} />
	</div>
);

function Drawn({ code }: { readonly code: string }) {
	const { t } = useMessages(messages);
	const { title } = useDrawing();
	return (
		<div className={styles.diagram}>
			<Diagram label={title || t("diagram")} source={code} />
		</div>
	);
}

function Stats({ part }: { readonly part: StatsPart }) {
	return (
		<dl className={styles.stats}>
			{part.stats.map(({ label, value, note, tone }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a call's stats never change
				<div key={at}>
					<dt dir="auto">{label}</dt>
					<dd>
						<span className={styles.figure} dir="auto">
							{value}
						</span>
						{note === "" && tone === undefined ? null : (
							<small dir="auto">
								{tone === undefined ? null : <Dot tone={tone} />}
								{note}
							</small>
						)}
					</dd>
				</div>
			))}
		</dl>
	);
}

function Progress({ part }: { readonly part: ProgressPart }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.progress}>
			{part.bars.map(({ label, value, of, percent, note, tone }, at) => {
				const words = percent ? t("percent", value) : t("outOf", value, of);
				return (
					<Meter.Root
						aria-valuetext={words}
						className={styles.meter ?? ""}
						data-tone={tone}
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's bars never change
						key={at}
						max={of}
						min={0}
						value={Math.min(of, Math.max(0, value))}
					>
						<Meter.Label dir="auto">{label}</Meter.Label>
						<span aria-hidden="true" className={styles.value}>
							{words}
						</span>
						<Meter.Track>
							<Meter.Indicator />
						</Meter.Track>
						{note === "" ? null : (
							<small dir="auto">
								{tone === undefined ? null : <Dot tone={tone} />}
								{note}
							</small>
						)}
					</Meter.Root>
				);
			})}
		</div>
	);
}

function Steps({ part }: { readonly part: StepsPart }) {
	const { t } = useMessages(messages);
	const staged = part.steps.some(({ state }) => state !== undefined);
	return (
		<ol className={styles.steps}>
			{part.steps.map(({ text, note, state }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a call's steps never change
				<li data-state={state ?? (staged ? "next" : undefined)} key={at}>
					<span aria-hidden="true" className={styles.stepMark}>
						{state === "done" ? <CheckIcon /> : state === "failed" ? <CloseIcon /> : staged ? null : at + 1}
					</span>
					<span className={styles.stepText}>
						<span dir="auto">{text}</span>
						{state === undefined ? null : <span className={styles.hidden}> ({t(state)})</span>}
						{note === "" ? null : <small dir="auto">{note}</small>}
					</span>
				</li>
			))}
		</ol>
	);
}

const NOTICE_ICONS = { good: CheckIcon, warn: WarningIcon, bad: ErrorIcon, info: InfoIcon } as const;

function Notice({ part }: { readonly part: NoticePart }) {
	const { t } = useMessages(messages);
	const Icon = NOTICE_ICONS[part.tone];
	return (
		<div className={styles.notice} data-tone={part.tone} role="note">
			<Icon aria-hidden />
			<div>
				<span className={styles.hidden}>{t(part.tone)}: </span>
				{part.title === "" ? null : <strong dir="auto">{part.title}</strong>}
				{part.text === "" ? null : <Text text={part.text} />}
			</div>
		</div>
	);
}

function TabbedParts({ part }: { readonly part: TabsPart }) {
	const { tabs } = part;
	// By its name: an update may add a tab before the one shown.
	const [shown, setShown] = useKept(part, tabs[0]!.name, (value) =>
		tabs.some(({ name }) => name === value) ? (value as string) : undefined,
	);
	return (
		<Tabs.Root onValueChange={(name) => setShown(String(name))} value={shown}>
			<Tabs.List className={styles.tabs ?? ""}>
				{tabs.map(({ name }) => (
					<Tabs.Tab key={name} value={name}>
						{name}
					</Tabs.Tab>
				))}
				<Tabs.Indicator className={styles.tabMark ?? ""} />
			</Tabs.List>
			{tabs.map(({ name, items }) => (
				<Tabs.Panel className={styles.panel ?? ""} key={name} value={name}>
					<Parts items={items} />
				</Tabs.Panel>
			))}
		</Tabs.Root>
	);
}

function Fold({ part }: { readonly part: FoldPart }) {
	const [open, setOpen] = useKept(part, false, (value) => (typeof value === "boolean" ? value : undefined));
	return (
		<Collapsible.Root onOpenChange={setOpen} open={open}>
			<Collapsible.Trigger className={styles.fold ?? ""}>
				<ExpandMoreIcon aria-hidden />
				<span dir="auto">{part.title}</span>
			</Collapsible.Trigger>
			<Collapsible.Panel>
				<div className={styles.folded}>
					<Parts items={part.items} />
				</div>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}
