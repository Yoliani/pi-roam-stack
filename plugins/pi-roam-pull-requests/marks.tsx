// The marks of a pull request: its state's glyph, its checks' and its review's, each with its words.

import type { Check, ChecksState, PullState } from "./contract.ts";
import styles from "./pulls.module.css";

/** Two nodes and the line between them: joined when merged, cut when closed, dotted for a draft. */
export function PullGlyph({ state = "open" }: { readonly state?: PullState }) {
	return (
		<svg
			aria-hidden="true"
			className={styles.glyph}
			data-pull-state={state}
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="1.5"
			viewBox="0 0 16 16"
		>
			<circle cx="4" cy="3.5" r="1.75" />
			<circle cx="4" cy="12.5" r="1.75" />
			<circle cx="12" cy={state === "merged" ? 8.5 : 12.5} r="1.75" />
			<path d="M4 5.25v5.5" />
			{state === "merged" ? (
				<path d="M4 5.25c.4 2 2.4 3.25 6.25 3.25" />
			) : state === "closed" ? (
				<path d="M12 10.75V8M10.25 2l3.5 3.5M13.75 2l-3.5 3.5" />
			) : state === "draft" ? (
				<path d="M12 10.75V3.5" strokeDasharray="0.1 2.6" />
			) : (
				<path d="M12 10.75V5.5a2 2 0 0 0-2-2H7.75M9.5 1.75 7.75 3.5 9.5 5.25" />
			)}
		</svg>
	);
}

/** A dot for checks: full once over, a turning ring while they run. */
export function ChecksDot({ state }: { readonly state: ChecksState | Check["state"] }) {
	return state === "none" ? null : <span aria-hidden className={styles.dot} data-checks={state} />;
}
