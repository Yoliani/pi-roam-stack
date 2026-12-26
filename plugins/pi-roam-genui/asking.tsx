// A part that asks: what was filled in, the button that sends it as the person's message, and what shows once it went.

import { Button } from "@earendil-works/elanor-react";
import { type JsonValue, uuidv7 } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { CheckIcon, ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useState } from "react";
import styles from "./genui.module.css";
import { useDrawing, useKept } from "./kept.ts";
import { messages } from "./messages.ts";
import { messageOf, type Said } from "./say.ts";
import type { Part } from "./spec.ts";

const NO_READ = [] as const;

/** Sends as the person, over their own access: whoever may not write in the session can't press either. */
export function useSay() {
	const { session, title } = useDrawing();
	const main = useMainConversation(session);
	const conversation = main.kind === "ready" ? main.main : undefined;
	const hold = useHeld(AgentConversation, conversation && { session, conversation }, NO_READ);
	const sender = hold.kind === "ready" ? hold.held.can.send : undefined;
	const action = useAction(sender);
	return {
		may: sender !== undefined,
		/** Known to have no Send, not only still loading. */
		mayNot: hold.kind === "unavailable" || (hold.kind === "ready" && sender === undefined),
		pending: action.pending,
		error: action.error ?? (hold.kind === "failed" ? hold.error : undefined),
		say: async (words: string, said: readonly Said[]): Promise<boolean> => {
			if (sender === undefined) return false;
			const parts = [messageOf(words, said, title)];
			// As Send in the message box does: an agent at work reads it at its next step.
			const sent = await action.run((ctx) => sender.submit({ parts, whenBusy: "steer", requestId: uuidv7() }, ctx));
			return sent.kind === "done";
		},
	};
}

type Answer<T> = { readonly value: T; readonly sent: boolean };

/** What `part` was answered, and whether that went out. */
export function useAnswer<T extends JsonValue>(part: Part, initial: T, read: (value: JsonValue) => T | undefined) {
	const [kept, setKept] = useKept<{ value: T; sent: boolean }>(
		part,
		{ value: initial, sent: false },
		(stored) => {
			const { value, sent } = (stored ?? {}) as Partial<Answer<JsonValue>>;
			const known = value === undefined ? undefined : read(value);
			return known === undefined ? undefined : { value: known, sent: sent === true };
		},
		true,
	);
	return {
		value: kept.value,
		sent: kept.sent,
		set: (value: T) => setKept({ value, sent: false }),
		setSent: (sent: boolean) => setKept({ value: kept.value, sent }),
	};
}

/** The row under a part that asks. `missing`: what is still to fill in, said once a press found it. */
export function Foot(props: {
	readonly label: string;
	readonly words: string;
	readonly said: () => readonly Said[];
	readonly missing: string | undefined;
	readonly sent: boolean;
	readonly onSent: (sent: boolean) => void;
	/** A press that found something missing: where to bring the person. */
	readonly onMissing?: () => void;
	readonly children?: ReactNode;
}) {
	const { label, words, said, missing, sent, onSent, onMissing, children } = props;
	const { t } = useMessages(messages);
	const { may, mayNot, pending, error, say } = useSay();
	const [asked, setAsked] = useState(false);
	const press = async () => {
		if (missing !== undefined) {
			setAsked(true);
			onMissing?.();
			return;
		}
		setAsked(false);
		if (await say(words, said())) onSent(true);
	};
	return (
		<>
			<div className={styles.foot}>
				{sent ? (
					<>
						<output className={styles.sent}>
							<CheckIcon aria-hidden />
							{t("sent")}
						</output>
						<Button density="compact" hierarchy="tertiary" onClick={() => onSent(false)}>
							{t("change")}
						</Button>
					</>
				) : (
					<Button disabled={!may} hierarchy="primary" onClick={press} pending={pending}>
						{label}
					</Button>
				)}
				{children}
				{!sent && asked && missing !== undefined ? (
					<span className={styles.missing} role="alert">
						{missing}
					</span>
				) : null}
				{mayNot && !sent ? <span className={styles.quiet}>{t("mayNot")}</span> : null}
			</div>
			<ErrorLine text={error} />
		</>
	);
}
