// The line above the message box: how far the list is and the step at work; a press opens the whole list. It stands in
// Pi's own row there, beside the subagents and Share, so it takes no room of its own. Pi's Share is wrapped for that, not
// drawn again: every reader of the chat has it, and no other plugin here replaces it. Pi hides the row unless something
// in it says it belongs there (`data-subagents-bar`), so the line says so too.

import { Chip } from "@earendil-works/elanor-react";
import {
	contribute,
	type FacetHost,
	type MessagesOf,
	type PiRoamPrincipal,
	type SessionId,
	type Translator,
} from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	Popover,
	SheetFrame,
	TaskAltIcon,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { SessionHere } from "@earendil-works/pi-roam/v1/web/coding";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useRef } from "react";
import { isOver, progressOf } from "./book.ts";
import styles from "./checklist.module.css";
import type { List } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Activity, useActivity, useChecklist } from "./on-page.ts";
import { checklistPlugin } from "./plugin.ts";
import { Checklist } from "./steps.tsx";

type HereProps = { readonly session: SessionId };

/** Takes Pi's own from the page's registry first, and only then puts the wrapper in its place. */
export function line(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, checklistPlugin.id("line"), (self) => {
		const components = self.registry(Components);
		const wrapper = self.writable<ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, wrapper);
		const wrap = (now: typeof components.value) => {
			if (wrapper.value.length > 0) return;
			const BuiltIn = now.get(SessionHere.name)?.value.component as ComponentType<HereProps> | undefined;
			if (BuiltIn !== undefined) wrapper.set([componentOf(SessionHere, withLine(BuiltIn), { replaces: true })]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

function withLine(BuiltIn: ComponentType<HereProps>) {
	return function HereWithLine({ session }: HereProps) {
		return (
			<>
				<Line session={session} />
				<BuiltIn session={session} />
			</>
		);
	};
}

const SHEET = "edgardo-checklist";

export function Line({ session }: HereProps) {
	const { t } = useMessages(messages);
	const held = useChecklist(session);
	const activity = useActivity(session);
	const isNarrow = useNarrowViewport();
	const popup = usePopup();
	const sheet = useSheet();
	const focus = useRef<HTMLDivElement>(null);
	const isSheet = isNarrow || sheet.isOpen(SHEET);
	if (held === undefined) return null;
	const { list, earlier } = held.data;
	// The last step was removed under an open list: it stays open, or Back would close nothing.
	const isOpen = popup.open || sheet.isOpen(SHEET);
	if (list === null && earlier.length === 0 && !isOpen) return null;
	const { words, mark } = lineWords(list, activity, t);
	const button = (
		<button
			aria-label={`${t("title")}: ${words.join(", ")}`}
			{...(isSheet ? { onClick: () => sheet.open(SHEET) } : {})}
			type="button"
		/>
	);
	const chip = (
		<Chip.Root className={styles.chip} data-checklist-line={mark} render={button} variant="soft">
			<Chip.Icon>{mark === "over" ? <TaskAltIcon /> : <WorkingMark working={mark === "working"} />}</Chip.Icon>
			<Chip.Label>
				<span className={styles.chipText}>
					{words.map((word, index) => (
						<span className={index === words.length - 1 ? styles.chipLast : styles.chipFirst} key={word}>
							{word}
						</span>
					))}
				</span>
			</Chip.Label>
		</Chip.Root>
	);
	const whole = <Checklist activity={activity} earlier={earlier} edits={held.can.send} list={list} />;
	return (
		<div className={styles.line} data-subagents-bar="">
			{isSheet ? (
				<>
					{chip}
					{sheet.isOpen(SHEET) ? (
						<SheetFrame onClose={sheet.close} title={t("title")}>
							{whole}
						</SheetFrame>
					) : null}
				</>
			) : (
				<Popover.Root popup={popup}>
					<Popover.Trigger render={chip} />
					<Popover.Portal>
						<Popover.Positioner align="start" collisionAvoidance={{ side: "none" }} side="top" sideOffset={8}>
							<Popover.Popup className={styles.popup} initialFocus={focus} ref={focus}>
								<Popover.Title className={styles.title}>{t("title")}</Popover.Title>
								{whole}
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			)}
		</div>
	);
}

type Mark = Activity | "over";
type Say = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

/** What the line says, the part that may be cut last, and its mark. It spins only while an agent works on a step. */
function lineWords(list: List | null, activity: Activity, t: Say): { words: readonly string[]; mark: Mark } {
	if (list === null) return { words: [t("earlier")], mark: "over" };
	const { done, total, step } = progressOf(list);
	if (isOver(list)) return { words: [list.ended ? t("closed", done, total) : t("allDone", total)], mark: "over" };
	const count = t("count", done, total);
	if (activity === "waiting") return { words: [count, t("waiting"), ...(step === "" ? [] : [step])], mark: "waiting" };
	if (step !== "")
		return activity === "working"
			? { words: [count, step], mark: "working" }
			: { words: [count, t("paused"), step], mark: "paused" };
	const blocked = list.steps.find(({ state }) => state === "blocked");
	return { words: blocked === undefined ? [count] : [count, t("why", t("blocked"), blocked.text)], mark: "paused" };
}
