// A flow: its steps in one column, numbered, at any width. An arrow leads down to the next step; one past other steps
// runs in a lane beside them, down on the left and back up on the right. Each step also says where it leads.
//
// The grid gives each step four rows, so an arrow meets a step where it should however tall its texts are: from its top
// to where arrows arrive (its first line), on to where they leave (its last), its foot, and the gap below it.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import { type Jump, jumpsOf } from "./geometry.ts";
import { messages } from "./messages.ts";
import { type Exit, exitWords, type Flow } from "./visual.ts";
import styles from "./visuals.module.css";

const ROWS = 4;
const row = (step: number) => step * ROWS + 1;
const arrives = (step: number) => row(step) + 1;
const leaves = (step: number) => row(step) + 2;

export function FlowView({ flow: { steps } }: { readonly flow: Flow }) {
	const { t } = useMessages(messages);
	const jumps = jumpsOf(steps);
	const lanes = (down: boolean) =>
		Math.max(0, ...jumps.filter(({ from, to }) => to > from === down).map(({ lane }) => lane + 1));
	const said = (from: number, { to, label }: Exit) =>
		t(to > from ? "leadsTo" : "backTo", label, `${to + 1}. ${steps[to]!.text}`);
	return (
		<>
			<p className={styles.hidden}>{t("flowOf", steps.length)}</p>
			<ol
				className={styles.flow}
				style={
					{
						"--lanes-down": lanes(true),
						"--lanes-up": lanes(false),
						gridTemplateRows: `repeat(${steps.length}, var(--end) auto var(--end) var(--gap))`,
					} as CSSProperties
				}
			>
				{steps.map(({ text, note, exits }, at) => {
					const onward = exits.length === 1 && exits[0]!.to === at + 1 && exits[0]!.label === "";
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's steps never change
						<li key={at}>
							<div className={styles.step} style={{ gridRow: `${row(at)} / span 3` }}>
								<b>{at + 1}</b>
								<div>
									<span dir="auto">{text}</span>
									{note === "" ? null : <small dir="auto">{note}</small>}
									{exits.map((exit, index) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: a call's steps never change
										<small key={index}>
											{onward ? null : (
												<span aria-hidden="true" className={styles.exit} dir="auto">
													{exitWords(exit)}
												</span>
											)}
											<span className={styles.hidden}>{said(at, exit)}</span>
										</small>
									))}
									{exits.length === 0 && at < steps.length - 1 ? <small>{t("ends")}</small> : null}
								</div>
							</div>
							{exits.some(({ to }) => to === at + 1) ? (
								<i aria-hidden="true" className={styles.next} style={{ gridRow: row(at) + 3 }} />
							) : null}
						</li>
					);
				})}
				{jumps.map((jump) => (
					<JumpArrow jump={jump} key={`${jump.from}.${jump.to}`} />
				))}
			</ol>
		</>
	);
}

function JumpArrow({ jump: { from, to, lane } }: { readonly jump: Jump }) {
	const down = to > from;
	return (
		<li
			aria-hidden="true"
			className={styles.jump}
			data-visual-jump={down ? "down" : "up"}
			style={
				{
					"--lane": lane,
					gridRow: down ? `${leaves(from)} / ${arrives(to)}` : `${arrives(to)} / ${leaves(from)}`,
				} as CSSProperties
			}
		/>
	);
}
