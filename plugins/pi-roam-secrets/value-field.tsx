// The field a value is typed or pasted in: dots unless the person asks to see it, several lines allowed, and nothing for
// the browser to remember, correct or send off for spelling. Enter saves; Shift+Enter makes a line.

import { Button, Field, IconButton, TextArea } from "@earendil-works/elanor-react";
import { useMessages, VisibilityIcon, VisibilityOffIcon } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { tidied, UNSEEN, wrongValue } from "./rules.ts";
import styles from "./secrets.module.css";

/** The most lines the field grows to. */
const ROWS_MAX = 6;

/** Whether `value` can be saved. */
export const savable = (value: string): boolean => wrongValue(tidied(value)) === undefined;

export function ValueField({
	label,
	value,
	onChange,
	onEnter,
	autoFocus = false,
}: {
	readonly label: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly onEnter: () => void;
	readonly autoFocus?: boolean;
}) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(false);
	const wrong = value === "" ? undefined : wrongValue(tidied(value));
	const lines = value.trimEnd().split("\n").length;
	return (
		<Field.Root invalid={wrong === "unseen" || wrong === "long"}>
			<Field.Label>{label}</Field.Label>
			<span className={styles.field}>
				<TextArea
					autoCapitalize="off"
					autoComplete="off"
					autoCorrect="off"
					// the one field of a form the person just opened.
					autoFocus={autoFocus}
					className={shown ? undefined : styles.masked}
					data-1p-ignore=""
					data-lpignore="true"
					data-secrets-value=""
					monospace
					onKeyDown={(event) => {
						if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
						event.preventDefault();
						onEnter();
					}}
					onValueChange={onChange}
					rows={Math.min(lines, ROWS_MAX)}
					spellCheck={false}
					value={value}
				/>
				<IconButton
					aria-label={shown ? t("valueHide") : t("valueShow")}
					aria-pressed={shown}
					data-secrets-value-show=""
					density="default"
					hierarchy="tertiary"
					onClick={() => setShown(!shown)}
				>
					{shown ? <VisibilityOffIcon /> : <VisibilityIcon />}
				</IconButton>
			</span>
			<Field.Description data-secrets-value-hint="">
				{wrong === "unseen" ? (
					<>
						{t("unseen")}{" "}
						<Button
							data-secrets-unseen=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => onChange(value.replace(UNSEEN, ""))}
						>
							{t("unseenAct")}
						</Button>
					</>
				) : wrong !== undefined ? (
					t(wrong === "short" ? "tooShort" : "tooLong")
				) : lines > 1 ? (
					t("valueLines", lines)
				) : (
					t("valueHint")
				)}
			</Field.Description>
		</Field.Root>
	);
}
