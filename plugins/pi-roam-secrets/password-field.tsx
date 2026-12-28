// A login's password: the masked field, and a generator under it. A password agents couldn't be given is said so while
// it is typed; it can be saved all the same, unless they may use the login already.

import { Button, Field, SegmentedControl } from "@earendil-works/elanor-react";
import { RefreshIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { generated, LENGTH_MAX, LENGTH_MIN, LENGTH_START } from "./generator.ts";
import { messages } from "./messages.ts";
import { hiddenAs } from "./rules.ts";
import styles from "./secrets.module.css";
import { SecretField } from "./value-field.tsx";

export function PasswordField({
	value,
	onChange,
	onEnter,
	keeps,
	shared,
}: {
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly onEnter: () => void;
	/** Empty keeps the password there is. */
	readonly keeps: boolean;
	/** Agents may use the login. */
	readonly shared: boolean;
}) {
	const { t } = useMessages(messages);
	const [asked, setAsked] = useState<{ readonly length: number; readonly symbols: boolean }>();
	const id = useId();
	const make = (next: { readonly length: number; readonly symbols: boolean }) => {
		setAsked(next);
		onChange(generated(next));
	};
	const as = hiddenAs(value);
	const wrong = as === "short" || as === "unseen" ? as : undefined;
	const hint =
		wrong === "unseen"
			? t(shared ? "passwordUnseen" : "passwordUnseenHint")
			: wrong === "short"
				? t(shared ? "passwordShort" : "passwordShortHint")
				: value === "" && keeps
					? t("passwordKeeps")
					: undefined;
	return (
		<div className={styles.where}>
			<SecretField
				data={{ "data-secrets-password": "" }}
				hint={hint}
				invalid={shared && wrong !== undefined}
				label={t(keeps ? "newPassword" : "password")}
				// A password has one line; a line break came with a paste.
				onChange={(next) => onChange(next.replace(/[\r\n]+/g, ""))}
				onEnter={onEnter}
				value={value}
			/>
			{asked === undefined ? (
				<Button
					className={styles.back}
					data-secrets-generate=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<RefreshIcon />}
					onClick={() => make({ length: LENGTH_START, symbols: true })}
				>
					{t("generate")}
				</Button>
			) : (
				<div className={styles.generator} data-secrets-generator="">
					<Field.Root>
						<label className={styles.label} htmlFor={id}>
							{t("generateLength", asked.length)}
						</label>
						<input
							className={styles.range}
							id={id}
							max={LENGTH_MAX}
							min={LENGTH_MIN}
							onChange={(event) => make({ ...asked, length: event.currentTarget.valueAsNumber })}
							type="range"
							value={asked.length}
						/>
					</Field.Root>
					<div className={styles.generatorEnd}>
						<SegmentedControl.Root<"with" | "without">
							aria-label={t("generateSymbols")}
							className={styles.choice}
							density="compact"
							onValueChange={([next]) => {
								if (next !== undefined) make({ ...asked, symbols: next === "with" });
							}}
							value={[asked.symbols ? "with" : "without"]}
						>
							<SegmentedControl.Item value="with">{t("generateWith")}</SegmentedControl.Item>
							<SegmentedControl.Item value="without">{t("generateWithout")}</SegmentedControl.Item>
						</SegmentedControl.Root>
						<Button
							data-secrets-generate=""
							density="compact"
							hierarchy="secondary"
							iconStart={<RefreshIcon />}
							onClick={() => make(asked)}
						>
							{t("generateAgain")}
						</Button>
					</div>
				</div>
			)}
		</div>
	);
}
