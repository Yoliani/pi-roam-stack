// The harnesses as models on the page: the provider's settings, a step's card and the form of a question.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { FacetSelf, Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	PickRow,
	type RequestFormProps,
	RowHeading,
	RowList,
	requestForm,
	SmartToyIcon,
	SwitchRow,
	TerminalIcon,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow } from "@earendil-works/pi-roam/v1/web/harness";
import { ModelsRefreshedRow } from "@earendil-works/pi-roam/v1/web/providers";
import {
	type CardArgs,
	type Label,
	SessionParts,
	sidePart,
	type ToolCard,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef } from "react";
import { HARNESS_IDS, HARNESSES } from "../harnesses.ts";
import { LEVELS, type Level } from "../levels.ts";
import { messages } from "../messages.ts";
import { AT_ONCE, HarnessFields, HarnessProvider, HarnessQuestion, levelFor, STEP_TOOL } from "./contract.ts";
import { FieldsForm } from "./fields-form.tsx";
import { CAME_KIND, OWN_KIND } from "./own.ts";
import { OwnPane, OwnPaneView, OwnStarted, OwnTabName, ownRoute } from "./own-pane.tsx";
import styles from "./page.module.css";
import { isPartial } from "./permission.tsx";
import { useStill } from "./still.ts";

export function enginePage(self: FacetSelf): void {
	thingPage(self, HarnessProvider, {
		title: messages.message("providerTitle"),
		icon: TerminalIcon,
		views: [],
		configuration: true,
		settings: { component: ProviderSettings, read: SETTINGS_READ },
	});
	toolCard(self, STEP_TOOL, STEP_CARD);
	self.contribute(SessionParts, [
		sidePart({
			token: OwnPane,
			title: messages.message("ownUnnamed"),
			icon: SmartToyIcon,
			component: OwnPaneView,
			route: ownRoute,
			opens: "open",
			tabs: "each",
			tabName: OwnTabName,
		}),
	]);
	requestForm(self, HarnessQuestion, QuestionForm);
	requestForm(self, HarnessFields, FieldsForm);
}

const SETTINGS_READ = ["settings", "modelsRefreshedAt"] as const;

function ProviderSettings({ held, readOnly }: ThingSettingsProps<typeof HarnessProvider, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { settings } = held.data;
	const { atOnce, leads } = settings;
	const rules = readOnly ? undefined : held.can.rules;
	const levels = readOnly ? undefined : held.can.levels;
	const leading = readOnly ? undefined : held.can.leading;
	// Its own action: reading the lists takes a while, and the rest goes on.
	const refreshing = useAction(held);
	const manage = readOnly ? undefined : held.can.manage;
	return (
		<Stack gap="small">
			<Text className={styles.note}>{t("settingsNote")}</Text>
			<RowHeading>{t("howStarts")}</RowHeading>
			<RowList>
				{HARNESS_IDS.map((id) => {
					const { title, starts } = HARNESSES[id];
					const level = levelFor(settings, id);
					const offered: readonly Level[] = [...LEVELS.filter((one) => starts[one] !== undefined), "own"];
					return (
						<PickRow
							data={{ "data-harness-start": id }}
							description={`${t("levelAbout", level, id)}${level === "bypass" ? ` ${t("bypassRisk")}` : ""}`}
							key={id}
							label={title}
							options={offered.map((one) => ({ value: one, label: t("levelName", one, isPartial(id)) }))}
							pending={action.pending}
							presentation="dropdown"
							value={level}
							{...(levels && {
								onPick: (to: string) =>
									// Cast: one of the options above.
									void action.run((ctx) => levels.setLevel({ harness: id, level: to as Level }, ctx)),
							})}
						/>
					);
				})}
				<LimitRow
					data={{ "data-harness-at-once": "" }}
					description={t("atOnceNote")}
					format={(count) => (count === 0 ? t("noLimit") : String(count))}
					label={t("atOnce")}
					pending={action.pending}
					presets={AT_ONCE}
					value={atOnce}
					{...(rules && {
						onPick: (to: number) => void action.run((ctx) => rules.setAtOnce({ atOnce: to }, ctx)),
					})}
				/>
				<SwitchRow
					checked={leads}
					data={{ "data-harness-leads": leads ? "on" : "off" }}
					description={t("leadsNote")}
					disabled={action.pending}
					label={t("leads")}
					onChange={leading && ((to: boolean) => void action.run((ctx) => leading.setLeads({ leads: to }, ctx)))}
				/>
				<ModelsRefreshedRow
					refreshedAt={held.data.modelsRefreshedAt}
					{...(manage && {
						refresh: {
							run: () => void refreshing.run((ctx) => manage.refreshModels({}, ctx)),
							pending: refreshing.pending,
						},
					})}
				/>
			</RowList>
			<ErrorLine text={action.error ?? refreshing.error} />
		</Stack>
	);
}

/** The step's words, as the harness gave them. */
function stepOf(args: CardArgs): { readonly title: string; readonly kind: string; readonly file: string } {
	const { title, kind, file } = (args.kind === "object" ? args.value : {}) as Record<string, unknown>;
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	return { title: text(title), kind: text(kind), file: text(file) };
}

/** What a step's kind (ACP's) looks like in the transcript. */
const LOOKS: Readonly<Record<string, Label["kind"]>> = {
	read: "read",
	edit: "edit",
	delete: "edit",
	move: "edit",
	search: "search",
};

const label = (args: CardArgs, isRunning: boolean): Label => {
	const { title, kind } = stepOf(args);
	if (kind === CAME_KIND) return { kind: "tool", verb: messages.message("messageCame") };
	if (kind === OWN_KIND) return { kind: "agent", verb: messages.message("ownStarted"), object: title };
	if (title === "") return { kind: "tool", verb: messages.message("stepUnnamed") };
	if (kind === "execute")
		return { kind: "command", verb: messages.message(isRunning ? "stepRunning" : "stepRan", title), object: title };
	return { kind: LOOKS[kind] ?? "tool", verb: messages.message("stepDone", title) };
};

export const STEP_CARD: ToolCard = {
	// A subagent of the harness's own stands in the chat as one of Pi's does.
	standalone: (args) => stepOf(args).kind === OWN_KIND,
	item: OwnStarted,
	describe: ({ args }) => label(args, false),
	running: ({ args }) => label(args, true),
	// What came of it: the end of what it gave, else the file it was about.
	description: ({ args, output, status }) => {
		const lines = output.split("\n").filter((line) => line.trim() !== "");
		return (status === "error" ? lines[0] : lines.at(-1)) ?? (stepOf(args).file || undefined);
	},
	// The run's line counts the steps itself.
	summary: (count, place) => ({ message: messages.message("stepsTaken", place), count }),
	file: ({ args }) => {
		const { kind, file } = stepOf(args);
		return file !== "" && (kind === "read" || kind === "edit") ? file : undefined;
	},
	input: ({ details }) => {
		const { input, language } = (details ?? {}) as { readonly input?: string; readonly language?: string };
		return input === undefined || input === "" ? null : { code: input, ...(language && { language }) };
	},
};

function QuestionForm({
	input: { detail, options },
	compact,
	canAnswer,
	pending,
	answer,
}: RequestFormProps<Static<typeof HarnessQuestion.input>, Static<typeof HarnessQuestion.answer>>) {
	const { t } = useMessages(messages);
	const row = useRef<HTMLDivElement>(null);
	const still = useStill(row);
	return (
		<Stack gap="small">
			<pre className={styles.detail} data-compact={compact ? "" : undefined} data-harness-asks="">
				{detail}
			</pre>
			{canAnswer && !options.some(({ allows }) => allows) && (
				<Text className={styles.note}>{t("questionTooLong")}</Text>
			)}
			{canAnswer && (
				<Stack direction="row" gap="small" ref={row} wrap="wrap" {...still}>
					{options.map(({ id, name, allows }) => (
						<Button
							data-harness-option={id}
							hierarchy={allows ? "primary" : "secondary"}
							key={id}
							onClick={() => void answer({ option: id })}
							pending={pending}
						>
							{name}
						</Button>
					))}
				</Stack>
			)}
		</Stack>
	);
}
