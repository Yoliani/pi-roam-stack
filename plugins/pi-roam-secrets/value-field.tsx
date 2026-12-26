// The field a value is typed or pasted in: dots unless the person asks to see it, several lines allowed, and nothing for
// the browser to remember, correct or send off for spelling. Enter saves; Shift+Enter makes a line.

import { Field, IconButton, TextArea } from "@earendil-works/elanor-react";
import { useMessages, VisibilityIcon, VisibilityOffIcon } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import styles from "./secrets.module.css";

/** The most lines the field grows to. */
const ROWS_MAX = 6;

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
	const lines = value.trimEnd().split("\n").length;
	return (
		<Field.Root>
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
			{lines > 1 ? <Field.Description>{t("valueLines", lines)}</Field.Description> : null}
		</Field.Root>
	);
}
