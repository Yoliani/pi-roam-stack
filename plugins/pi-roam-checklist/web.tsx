// The plugin on the page: the line above the message box, what the transcript shows of changes, and the switch in Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, TaskAltIcon, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { entryRenderer, type Label, type ToolCard, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./checklist.module.css";
import { CHANGE_TOOL, ChecklistTools, READ_TOOL, SET_TOOL, SWITCHES, type Told, ToldEntry } from "./contract.ts";
import { line } from "./line.tsx";
import { messages } from "./messages.ts";

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	line(host);
	toolCard(
		self,
		SET_TOOL,
		card("cardLists", ({ steps, after }) => {
			const count = Array.isArray(steps) ? steps.length : 0;
			return messages.message(after === undefined ? "cardSet" : "cardAdded", count);
		}),
	);
	toolCard(
		self,
		CHANGE_TOOL,
		card("cardCount", ({ steps }) => {
			const done = Array.isArray(steps) ? steps.filter((step) => isDone(step)).length : 0;
			return done === 0 ? messages.message("cardChanged") : messages.message("cardDone", done);
		}),
	);
	toolCard(self, READ_TOOL, { describe: () => ({ kind: "read", verb: messages.message("cardRead") }) });
	entryRenderer(self, ToldEntry, ({ entry }) => <Changed told={entry.data} />);
	switchesPage(self, ChecklistTools, {
		title: messages.message("title"),
		icon: TaskAltIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: SWITCHES,
		labels: { keep: { label: messages.message("keep") } },
	});
});

/** The model's own words come in here: anything may be in them. */
const isDone = (step: unknown) => typeof step === "object" && step !== null && "state" in step && step.state === "done";

function card(
	summary: "cardLists" | "cardCount",
	verbOf: (args: Readonly<Record<string, unknown>>) => Label["verb"],
): ToolCard {
	return {
		describe: ({ args }) => ({
			kind: "edit",
			verb: args.kind === "object" ? verbOf(args.value) : messages.message("cardChanged"),
		}),
		summary: (count, place) => ({ message: messages.message(summary, place), count }),
	};
}

function Changed({ told }: { readonly told: Told }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const isMine = me?.kind === "person" && me.person === told.person;
	return (
		<p className={styles.changed} data-checklist-changed="">
			{isMine ? t("changedMine", told.edits) : t("changedBy", told.name, told.edits)}
		</p>
	);
}
