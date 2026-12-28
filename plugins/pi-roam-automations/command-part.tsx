// The form's part for a command that is run before the agent is started: the command, where it runs, when it starts the
// agent, and a try of it before anything is saved.

import { Button, Field, Input, Text, TextArea } from "@earendil-works/elanor-react";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, PickRow, RowList, useAction, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import styles from "./automations.module.css";
import { Ways } from "./form.tsx";
import { messages } from "./messages.ts";
import { type Calls, resultWords } from "./on-page.ts";
import {
	type AutomationRow,
	COMMAND_MAX,
	type Command,
	LIMIT,
	LIMITS,
	type Target,
	TEXT_MAX,
	type Tried,
} from "./own.ts";
import { Marked, placeAt } from "./told.tsx";

/** What is typed of a command; it is kept while the agent is to start every time. */
export type TypedCommand = {
	readonly on: boolean;
	readonly line: string;
	/** `null`: none chosen, so it is the folder of the new sessions, if they have one. */
	readonly location: Command["location"] | null;
	readonly wakes: Command["wakes"];
	readonly text: string;
	readonly seconds: number;
};

export const typedCommandOf = (command: AutomationRow["command"]): TypedCommand =>
	command === null
		? { on: false, line: "", location: null, wakes: "fails", text: "", seconds: LIMIT }
		: { ...command, on: true };

/** `typed` as the command to run, or what is missing; `usual`: where it runs unless something else is chosen. */
export function commandOf(
	typed: TypedCommand,
	usual: Command["location"] | null,
): Command | "command" | "commandText" | "commandFolder" {
	const { line, wakes, text, seconds } = typed;
	const location = typed.location ?? usual;
	if (line.trim() === "") return "command";
	if (location === null) return "commandFolder";
	if (wakes === "shows" && text === "") return "commandText";
	return { line: line.trim(), location, wakes, text: wakes === "shows" ? text : "", seconds };
}

/** The folder new sessions of `target` work in, which its command runs in too unless another is chosen. */
export function useUsualFolder(target: Target | Target["kind"]): Command["location"] | null {
	const place = typeof target !== "string" && target.kind === "new" ? target : undefined;
	const nearest = useNearestDefaults(placeAt(place));
	if (place === undefined) return null;
	const location = place.location ?? (nearest.kind === "ready" ? nearest.defaults?.location : undefined);
	return location?.kind === "folder" ? location.location : null;
}

const WAKES = ["fails", "succeeds", "differs", "shows"] as const;

export function CommandPart({
	typed,
	usual,
	target,
	calls,
	onChange,
}: {
	readonly typed: TypedCommand;
	readonly usual: Command["location"] | null;
	readonly target: Target | Target["kind"];
	readonly calls: Calls;
	readonly onChange: (typed: TypedCommand) => void;
}) {
	const { t } = useMessages(messages);
	const set = (more: Partial<TypedCommand>) => onChange({ ...typed, ...more });
	const command = commandOf(typed, usual);
	const at = typeof target === "string" ? undefined : target;
	return (
		<Ways
			label={t("starts")}
			onPick={(way) => set({ on: way === "command" })}
			value={typed.on ? "command" : "always"}
			ways={[
				["always", t("startsAlways")],
				["command", t("startsByCommand")],
			]}
		>
			{!typed.on ? null : (
				<>
					<Field.Root className={styles.field}>
						<Field.Label>{t("command")}</Field.Label>
						<TextArea
							autoCapitalize="none"
							autoComplete="off"
							className={styles.code}
							maxLength={COMMAND_MAX}
							onValueChange={(line: string) => set({ line })}
							rows={2}
							spellCheck={false}
							value={typed.line}
						/>
						<Field.Description>{t("commandHint")}</Field.Description>
					</Field.Root>
					<RowList>
						{at === undefined ? (
							<ValueRow label={t("runsIn")} />
						) : (
							<ValueRow
								control={
									<LocationPicker
										empty={messages.message("pickFolder")}
										look="row"
										onChange={(location) => set({ location })}
										// Cast: the folder of an agent's proposal may still be as typed (`~/web`); the server places it.
										value={(typed.location ?? usual) as Location | null}
										workspace={placeAt(at)}
									/>
								}
								label={t("runsIn")}
							/>
						)}
						<PickRow
							data={{ "data-automation-wakes": "" }}
							label={t("startsIf")}
							onPick={(wakes) => set({ wakes: wakes as Command["wakes"] })}
							options={WAKES.map((value) => ({ value, label: t("wakesIf", value) }))}
							value={typed.wakes}
						/>
						<PickRow
							data={{ "data-automation-limit": "" }}
							label={t("limit")}
							onPick={(seconds) => set({ seconds: Number(seconds) })}
							options={LIMITS.map((value) => ({ value: String(value), label: t("seconds", value) }))}
							value={String(typed.seconds)}
						/>
					</RowList>
					{typed.wakes === "shows" ? (
						<Field.Root className={styles.field}>
							<Field.Label>{t("textIn")}</Field.Label>
							<Input
								autoCapitalize="none"
								autoComplete="off"
								maxLength={TEXT_MAX}
								onValueChange={(text: string) => set({ text })}
								spellCheck={false}
								value={typed.text}
							/>
							<Field.Description>{t("textHint")}</Field.Description>
						</Field.Root>
					) : null}
					<Text className={styles.quiet}>{t(typed.wakes === "differs" ? "differsHint" : "holdsHint")}</Text>
					<Text className={styles.quiet}>{t("commandRights")}</Text>
					<Text className={styles.quiet} data-automation-secrets="">
						{t("commandSecrets")}
					</Text>
					<Try calls={calls} command={typeof command === "string" ? undefined : command} target={at} />
				</>
			)}
		</Ways>
	);
}

/** What was tried, what came of it, and what the same command printed the time before. */
type Last = { readonly of: string; readonly tried: Tried; readonly before: string };

function Try({
	calls,
	command,
	target,
}: {
	readonly calls: Calls;
	readonly command: Command | undefined;
	readonly target: Target | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(calls);
	const [last, setLast] = useState<Last>();
	// What another command, or the same elsewhere, came to says nothing of this one; when it starts the agent may change.
	const of = command === undefined || target === undefined ? "" : JSON.stringify([command, target]);
	const run = () => {
		if (command === undefined || target === undefined) return;
		void action.run(async (ctx) => {
			const tried = await calls.tryCommand({ command, target }, ctx);
			setLast((was) => ({ of, tried, before: was?.of === of ? was.tried.print : "" }));
		});
	};
	return (
		<div className={styles.try}>
			<div className={styles.acts}>
				<Button
					data-automation-try=""
					disabled={of === ""}
					hierarchy="secondary"
					onClick={run}
					pending={action.pending}
				>
					{t("tryIt")}
				</Button>
			</div>
			<Text className={styles.quiet}>{t(of === "" ? "tryNeeds" : "tryHint")}</Text>
			<ErrorLine text={action.error} />
			{last === undefined || last.of !== of || action.pending ? null : <Came last={last} />}
		</div>
	);
}

function Came({ last: { tried, before } }: { readonly last: Last }) {
	const { t } = useMessages(messages);
	const { result, starts, output, isCut, print, why, detail } = tried;
	if (result === null)
		return (
			<output className={styles.why} data-automation-tried="not">
				{[t("notTried", why), detail].filter(Boolean).join(" ")}
			</output>
		);
	const verdict =
		starts !== null
			? t("wouldStart", starts)
			: result.timedOut
				? t("wouldStart", false)
				: before === ""
					? t("learned")
					: t(before === print ? "sameAgain" : "otherAgain");
	return (
		<output className={styles.came} data-automation-tried={String(starts)}>
			<span>{`${t("tried", resultWords(result, t))} ${verdict}`}</span>
			{output === "" ? (
				<span className={styles.quiet}>{t("printedNothing")}</span>
			) : (
				<>
					<span className={styles.quiet}>{t(isCut ? "printedEnd" : "printed")}</span>
					{/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so a keyboard has to reach it. */}
					<pre className={styles.printed} tabIndex={0}>
						<Marked text={output} />
					</pre>
				</>
			)}
		</output>
	);
}
