// Where a question is written: the text that goes with it, its rounds, and what it will take before it is put.

import { Button, Field, SegmentedControl, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Owned, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { type Look, MATERIAL_MAX, QUESTION_MAX, ROUNDS_MAX, type Setup } from "./contract.ts";
import styles from "./council.module.css";
import { estimate } from "./estimate.ts";
import { messages } from "./messages.ts";

export type Asked = { readonly question: string; readonly material: string; readonly rounds: number };

export function QuestionForm({
	of,
	setup,
	looks,
	before = 0,
	put,
}: {
	readonly of: Owned;
	readonly setup: Setup;
	readonly looks: { readonly members: readonly Look[]; readonly chair: Look } | undefined;
	/** For a follow-up: how many characters of what was said go along. */
	readonly before?: number;
	readonly put: (asked: Asked, ctx: Context) => Promise<unknown>;
}) {
	const { t } = useMessages(messages);
	const action = useAction(of);
	const roundsLabel = useId();
	const [question, setQuestion] = useState("");
	const [material, setMaterial] = useState<string>();
	const [rounds, setRounds] = useState(setup.rounds);
	const isFollowUp = before > 0;
	const gone = looks && [...looks.members, looks.chair].find(({ there }) => !there);
	const size = question.length + (material?.length ?? 0) + before;
	const takes = looks === undefined ? undefined : estimate(setup, looks, rounds, size);
	const isReady = question.trim() !== "" && looks !== undefined && gone === undefined;
	const start = () => {
		if (!isReady) return;
		void action
			.run((ctx) => put({ question: question.trim(), material: material ?? "", rounds }, ctx))
			.then((reply) => {
				if (reply.kind !== "done") return;
				setQuestion("");
				setMaterial(undefined);
			});
	};
	return (
		<form
			className={styles.ask}
			data-council-ask=""
			onSubmit={(event) => {
				event.preventDefault();
				start();
			}}
		>
			<Field.Root className={styles.field}>
				<Field.Label>{t(isFollowUp ? "followUp" : "ask")}</Field.Label>
				<TextArea
					maxLength={QUESTION_MAX}
					onValueChange={(value: string) => setQuestion(value)}
					rows={isFollowUp ? 2 : 3}
					value={question}
				/>
			</Field.Root>
			{material === undefined ? (
				<Button className={styles.start} density="compact" hierarchy="tertiary" onClick={() => setMaterial("")}>
					{t("addMaterial")}
				</Button>
			) : (
				<Field.Root className={styles.field}>
					<Field.Label>{t("material")}</Field.Label>
					<TextArea
						maxLength={MATERIAL_MAX}
						onValueChange={(value: string) => setMaterial(value)}
						rows={5}
						value={material}
					/>
				</Field.Root>
			)}
			<div className={styles.askFoot}>
				<div className={styles.rounds}>
					<span className={styles.quiet} id={roundsLabel}>
						{t("rounds")}
					</span>
					<SegmentedControl.Root
						aria-labelledby={roundsLabel}
						density="compact"
						// A press on the one chosen would clear it: one always is.
						onValueChange={([next]) => next !== undefined && setRounds(Number(next))}
						value={[String(rounds)]}
					>
						{Array.from({ length: ROUNDS_MAX }, (_, at) => (
							<SegmentedControl.Item key={String(at + 1)} value={String(at + 1)}>
								{at + 1}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				</div>
				<Text className={styles.takes} data-council-estimate="">
					{takes === undefined ? "" : t("estimate", takes.calls, takes.cost, takes.unpriced)}
				</Text>
				<Button
					data-council-start=""
					disabled={!isReady}
					hierarchy="primary"
					pending={action.pending}
					type="submit"
				>
					{t("start")}
				</Button>
			</div>
			<ErrorLine text={gone === undefined ? action.error : t("gone", gone.name)} />
		</form>
	);
}
