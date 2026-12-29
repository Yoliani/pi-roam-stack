// What a harness asks with fields, as a form: under its step in the chat and in the Inbox.

import { Button, Input, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type Field, type HarnessFields, HEADING_MAX } from "./contract.ts";
import styles from "./page.module.css";
import { useStill } from "./still.ts";

type Values = Readonly<Record<string, readonly string[]>>;

export function FieldsForm({
	input: { title, fields },
	canAnswer,
	pending,
	answer,
}: RequestFormProps<Static<typeof HarnessFields.input>, Static<typeof HarnessFields.answer>>) {
	const { t } = useMessages(messages);
	const [values, setValues] = useState<Values>(() => Object.fromEntries(fields.map(({ id, first }) => [id, first])));
	const form = useRef<HTMLDivElement>(null);
	const still = useStill(form);
	const isMissing = fields.some(
		({ id, kind, isNeeded }) => isNeeded && kind !== "yes" && (values[id] ?? []).every((value) => value === ""),
	);
	return (
		<Stack data-harness-fields="" gap="small" ref={form} {...still}>
			{/* The heading has a short one already. */}
			{title.length > HEADING_MAX && <Text render={<p />}>{title}</Text>}
			{fields.map((field) => (
				<One
					field={field}
					key={field.id}
					onChange={canAnswer ? (next) => setValues((now) => ({ ...now, [field.id]: next })) : undefined}
					values={values[field.id] ?? []}
				/>
			))}
			{canAnswer && (
				<>
					<Text className={styles.note}>{t("fieldsNote")}</Text>
					<Stack direction="row" gap="small" wrap="wrap">
						<Button
							data-harness-send=""
							disabled={isMissing}
							onClick={() => {
								const given = fields.map(({ id }) => ({ id, values: [...(values[id] ?? [])] }));
								void answer({ isAnswered: true, given });
							}}
							pending={pending}
						>
							{t("fieldsSend")}
						</Button>
						<Button
							data-harness-skip=""
							hierarchy="secondary"
							onClick={() => void answer({ isAnswered: false, given: [] })}
							pending={pending}
						>
							{t("fieldsSkip")}
						</Button>
					</Stack>
				</>
			)}
		</Stack>
	);
}

function One({
	field: { title, about, kind, options, isNeeded },
	values,
	onChange,
}: {
	readonly field: Field;
	readonly values: readonly string[];
	readonly onChange: ((next: readonly string[]) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const name = useId();
	const label = isNeeded ? t("fieldNeeded", title) : title;
	const isDisabled = onChange === undefined;
	if (kind === "text" || kind === "number") {
		const box = {
			"aria-labelledby": `${name}-label`,
			disabled: isDisabled,
			value: values[0] ?? "",
		};
		return (
			<div className={styles.field}>
				<span id={`${name}-label`}>{label}</span>
				{about === "" ? null : <Text className={styles.note}>{about}</Text>}
				{kind === "number" ? (
					<Input {...box} inputMode="decimal" onChange={(event) => onChange?.([event.currentTarget.value])} />
				) : (
					<TextArea {...box} onChange={(event) => onChange?.([event.currentTarget.value])} rows={2} />
				)}
			</div>
		);
	}
	const isMany = kind === "many";
	const choices = kind === "yes" ? [{ value: "yes", name: t("fieldYes"), about: "" }] : options;
	const none = kind === "one" && !isNeeded ? [{ value: "", name: t("fieldNone"), about: "" }] : [];
	return (
		<fieldset className={styles.field} disabled={isDisabled}>
			<legend>{label}</legend>
			{about === "" ? null : <Text className={styles.note}>{about}</Text>}
			{[...choices, ...none].map((option) => (
				<label className={styles.option} key={option.value}>
					<input
						checked={option.value === "" ? values.length === 0 : values.includes(option.value)}
						name={name}
						onChange={(event) => {
							const others = isMany ? values.filter((value) => value !== option.value) : [];
							onChange?.(
								event.currentTarget.checked && option.value !== "" ? [...others, option.value] : others,
							);
						}}
						type={kind === "one" ? "radio" : "checkbox"}
						value={option.value}
					/>
					<span>
						{option.name}
						{option.about === "" ? null : <span className={styles.note}> {option.about}</span>}
					</span>
				</label>
			))}
		</fieldset>
	);
}
