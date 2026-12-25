// A drawing in the transcript: its title, the drawing, what must be known to read it right.

import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useState } from "react";
import { arrived, arriving } from "./arrival.ts";
import { BarsView, LineView } from "./chart-view.tsx";
import { FlowView } from "./flow-view.tsx";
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
			<Drawing visual={visual} />
			{visual.note === "" ? null : (
				<p className={styles.quiet} dir="auto">
					{visual.note}
				</p>
			)}
		</figure>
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
