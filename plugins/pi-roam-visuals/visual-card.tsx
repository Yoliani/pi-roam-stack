// A drawing in the transcript: its title, the drawing, what must be known to read it right.

import { CopyButton } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useState } from "react";
import { arrived, arriving } from "./arrival.ts";
import { BarsView, LineView } from "./chart-view.tsx";
import { rowsOf, tabbed } from "./copy.ts";
import { FlowView } from "./flow-view.tsx";
import { messages } from "./messages.ts";
import { CompareView, TableView } from "./table-view.tsx";
import { readVisual, type Visual } from "./visual.ts";
import styles from "./visuals.module.css";

export function VisualCard({ call }: { readonly call: ToolCall }) {
	const args = call.args.kind === "object" ? call.args.value : undefined;
	const visual = useMemo(() => readVisual(args), [args]);
	const { toolCall, details } = call;
	const [moves] = useState(() => arriving(toolCall, (details as { at?: unknown } | undefined)?.at));
	useEffect(() => arrived(toolCall), [toolCall]);
	return (
		<figure className={styles.visual} data-visual={visual.kind} data-visual-moves={moves || undefined}>
			{visual.title === "" ? null : (
				<figcaption className={styles.title} dir="auto">
					{visual.title}
				</figcaption>
			)}
			{visual.kind === "table" && visual.rows.length === 0 ? null : <Copy visual={visual} />}
			<Drawing visual={visual} />
			{visual.note === "" ? null : (
				<p className={styles.quiet} dir="auto">
					{visual.note}
				</p>
			)}
		</figure>
	);
}

/** Copies the data, for a spreadsheet or a document. Rows that aren't shown aren't there to copy: it says so. */
function Copy({ visual }: { readonly visual: Visual }) {
	const { t } = useMessages(messages);
	const text = () => {
		const words = { step: t("step"), text: t("stepText"), note: t("stepNote"), leadsTo: t("stepLeadsTo") };
		const rows = tabbed(rowsOf(visual, words));
		if (visual.kind !== "table") return rows;
		const left = [
			...(visual.moreRows > 0 ? [t("moreRows", visual.moreRows)] : []),
			...(visual.moreColumns > 0 ? [t("moreColumns", visual.moreColumns)] : []),
		];
		return [rows, ...left].join("\n");
	};
	return (
		<CopyButton
			aria-label={t("copy")}
			className={styles.copy ?? ""}
			copiedLabel={t("copied")}
			errorLabel={t("copyFailed")}
			hierarchy="tertiary"
			value={text}
		/>
	);
}

function Drawing({ visual }: { readonly visual: Visual }) {
	switch (visual.kind) {
		case "bars":
			return <BarsView chart={visual} />;
		case "line":
			return <LineView chart={visual} />;
		case "flow":
			return <FlowView flow={visual} />;
		case "compare":
			return <CompareView compare={visual} />;
		case "table":
			return <TableView table={visual} />;
	}
}
