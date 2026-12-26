// The parts a person answers: choices, a form, buttons and a quiz.

import { Button, Checkbox, Field as FieldLine, Input, Radio, Switch, TextArea } from "@earendil-works/elanor-react";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { CheckIcon, CloseIcon, ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useId, useRef, useState } from "react";
import { Foot, useAnswer, useSay } from "./asking.tsx";
import styles from "./genui.module.css";
import { useDrawing } from "./kept.ts";
import { messages } from "./messages.ts";
import type { ActionsPart, ChoicesPart, Field, FieldValue, FormPart, QuizPart } from "./spec.ts";

const texts = (value: JsonValue): string[] | undefined =>
	Array.isArray(value) && value.every((each) => typeof each === "string") ? (value as string[]) : undefined;

export function Choices({ part }: { readonly part: ChoicesPart }) {
	const { t } = useMessages(messages);
	const { title } = useDrawing();
	const { options, many, question } = part;
	const answer = useAnswer<string[]>(part, [], (value) =>
		texts(value)?.filter((name) => options.some((option) => option.name === name)),
	);
	const labelled = useId();
	const picked = answer.value;
	const rows = options.map(({ name, note, pick }) => (
		// biome-ignore lint/a11y/noLabelWithoutControl: the control is Elanor's, inside
		<label className={styles.option} data-picked={picked.includes(name) || undefined} key={name}>
			{many ? (
				<Checkbox.Root
					checked={picked.includes(name)}
					disabled={answer.sent}
					onCheckedChange={(on) =>
						// In the options' order, whatever the order of the ticks.
						answer.set(
							options.map((each) => each.name).filter((each) => (each === name ? on : picked.includes(each))),
						)
					}
				>
					<Checkbox.Indicator />
				</Checkbox.Root>
			) : (
				<Radio.Root value={name}>
					<Radio.Indicator />
				</Radio.Root>
			)}
			<span className={styles.optionText}>
				<span dir="auto">
					{name}
					{pick ? <em className={styles.recommended}>{t("recommended")}</em> : null}
				</span>
				{note === "" ? null : <small dir="auto">{note}</small>}
			</span>
		</label>
	));
	return (
		<section>
			{question === "" ? null : (
				<p className={styles.question} dir="auto" id={labelled}>
					{question}
				</p>
			)}
			{many ? (
				<fieldset aria-labelledby={question === "" ? undefined : labelled} className={styles.options}>
					{rows}
				</fieldset>
			) : (
				<Radio.Group
					aria-labelledby={question === "" ? undefined : labelled}
					className={styles.options ?? ""}
					disabled={answer.sent}
					onValueChange={(name) => answer.set([String(name)])}
					value={picked[0] ?? ""}
				>
					{rows}
				</Radio.Group>
			)}
			<Foot
				label={part.send || t("send")}
				missing={picked.length === 0 ? t(many ? "pickSome" : "pickOne") : undefined}
				onSent={answer.setSent}
				said={() => [{ label: "", value: many ? picked : picked[0]! }]}
				sent={answer.sent}
				words={question || part.send || title}
			/>
		</section>
	);
}

type Values = Record<string, FieldValue & JsonValue>;

/** A number as people type it: a comma may stand for the point. */
export function typedNumber(value: FieldValue | undefined): number | null {
	if (typeof value !== "string" || !/^\s*[-+]?(\d+([.,]\d*)?|[.,]\d+)\s*$/.test(value)) return null;
	return Number(value.replace(",", "."));
}

const empty = (value: FieldValue | undefined) =>
	value === undefined ||
	(typeof value === "string" ? value.trim() === "" : typeof value !== "boolean" && value.length === 0);

export function Form({ part }: { readonly part: FormPart }) {
	const { t } = useMessages(messages);
	const { fields, results, sends } = part;
	const start = Object.fromEntries(fields.map(({ id, start }) => [id, start])) as Values;
	const answer = useAnswer<Values>(part, start, (stored) => {
		if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return undefined;
		const given = stored as Values;
		return Object.fromEntries(
			fields.map(({ id, start }) => {
				const value = given[id];
				const alike = typeof value === typeof start && Array.isArray(value) === Array.isArray(start);
				return [id, (alike && value !== null ? value : start) as Values[string]];
			}),
		);
	});
	const values = answer.value;
	const [checked, setChecked] = useState(false);
	const form = useRef<HTMLDivElement>(null);
	const faults = fields.map((field) => ({ field, fault: faultOf(field, values[field.id]) }));
	const numberOf = (id: string) => typedNumber(values[id]);
	const wrong = faults.filter(({ fault }) => fault !== undefined);
	return (
		<section ref={form}>
			{part.secrets.length === 0 ? null : <p className={styles.secrets}>{t("secrets", part.secrets.join(", "))}</p>}
			<div className={styles.fields}>
				{faults.map(({ field, fault }) => (
					<FormField
						disabled={answer.sent}
						fault={checked ? fault : undefined}
						field={field}
						key={field.id}
						optional={!field.required && fields.some(({ required }) => required)}
						onChange={(value) => answer.set({ ...values, [field.id]: value as Values[string] })}
						value={values[field.id]!}
					/>
				))}
			</div>
			{results.length === 0 ? null : (
				<dl aria-live="polite" className={styles.results}>
					{results.map(({ label, unit, formula }) => {
						const value = formula.value(numberOf);
						return (
							<div key={label}>
								<dt dir="auto">{label}</dt>
								<dd>{value === null ? "–" : t("sum", value, unit)}</dd>
							</div>
						);
					})}
				</dl>
			)}
			{sends ? (
				<Foot
					label={part.send || t("send")}
					missing={wrong.length === 0 ? undefined : t("fillIn", wrong.length)}
					onMissing={() => {
						setChecked(true);
						const first = form.current?.querySelector(`[data-genui-field="${CSS.escape(wrong[0]!.field.id)}"]`);
						first?.querySelector<HTMLElement>("input, textarea, select, button, [tabindex='0']")?.focus();
					}}
					onSent={(sent) => {
						setChecked(false);
						answer.setSent(sent);
					}}
					said={() => [
						...fields.flatMap((field) => {
							const value = values[field.id]!;
							if (empty(value)) return [];
							const said =
								typeof value === "boolean"
									? t(value ? "yes" : "no")
									: typeof value === "string"
										? value.trim()
										: value;
							return [
								{ label: field.label, value: typeof said === "string" ? withUnit(said, field.unit) : said },
							];
						}),
						...results.flatMap(({ label, unit, formula }) => {
							const value = formula.value(numberOf);
							return value === null ? [] : [{ label, value: t("sum", value, unit) }];
						}),
					]}
					sent={answer.sent}
					words={part.send}
				/>
			) : null}
		</section>
	);

	function faultOf(field: Field, value: FieldValue | undefined): string | undefined {
		if (empty(value)) return field.required ? t("required") : undefined;
		if (field.kind !== "number") return undefined;
		const number = typedNumber(value);
		if (number === null) return t("notANumber");
		if (field.min !== undefined && number < field.min) return t("atLeast", field.min);
		if (field.max !== undefined && number > field.max) return t("atMost", field.max);
		return undefined;
	}
}

const withUnit = (value: string, unit: string) => (unit === "" ? value : `${value} ${unit}`);

/** More options than this are a list to open. */
const SHOWN_OPTIONS = 6;

function FormField(props: {
	readonly field: Field;
	readonly value: FieldValue;
	readonly fault: string | undefined;
	readonly disabled: boolean;
	/** Said of a field one may skip, where others are needed. */
	readonly optional: boolean;
	readonly onChange: (value: FieldValue) => void;
}) {
	const { field, value, fault, disabled, optional, onChange } = props;
	const { t } = useMessages(messages);
	const { kind, label, hint, unit, options, min, max } = field;
	const id = useId();
	const text = typeof value === "string" ? value : "";
	const described = [hint === "" ? "" : `${id}-hint`, fault === undefined ? "" : `${id}-fault`].join(" ").trim();
	const wide = kind === "long" || kind === "slider" || kind === "one" || kind === "many" || kind === "yes";
	const shared = {
		"aria-describedby": described || undefined,
		"aria-invalid": fault === undefined ? undefined : true,
		"aria-required": field.required || undefined,
		disabled,
	};
	const notes = (
		<>
			{hint === "" ? null : (
				<small dir="auto" id={`${id}-hint`}>
					{hint}
				</small>
			)}
			{fault === undefined ? null : (
				<small className={styles.missing} id={`${id}-fault`}>
					{fault}
				</small>
			)}
		</>
	);
	const typed = kind === "text" || kind === "long" || kind === "number" || kind === "date";
	const name = (
		<span dir="auto">
			{label}
			{unit === "" || kind === "slider" ? null : <span className={styles.optional}> ({unit})</span>}
			{optional && typed ? <span className={styles.optional}> {t("optional")}</span> : null}
		</span>
	);
	if (kind === "yes")
		return (
			<div className={styles.field} data-genui-field={field.id} data-wide>
				{/* biome-ignore lint/a11y/noLabelWithoutControl: the control is Elanor's, inside */}
				<label className={styles.switch}>
					{name}
					<Switch.Root {...shared} checked={value === true} onCheckedChange={(on) => onChange(on)}>
						<Switch.Thumb />
					</Switch.Root>
				</label>
				{notes}
			</div>
		);
	if (kind === "many" || (kind === "one" && options.length <= SHOWN_OPTIONS)) {
		const picked = Array.isArray(value) ? (value as readonly string[]) : [];
		const choices = options.map((option) => (
			// biome-ignore lint/a11y/noLabelWithoutControl: the control is Elanor's, inside
			<label className={styles.choice} key={option}>
				{kind === "many" ? (
					<Checkbox.Root
						checked={picked.includes(option)}
						disabled={disabled}
						onCheckedChange={(on) =>
							onChange(options.filter((each) => (each === option ? on : picked.includes(each))))
						}
					>
						<Checkbox.Indicator />
					</Checkbox.Root>
				) : (
					<Radio.Root value={option}>
						<Radio.Indicator />
					</Radio.Root>
				)}
				<span dir="auto">{option}</span>
			</label>
		));
		return (
			<div className={styles.field} data-genui-field={field.id} data-wide>
				<span className={styles.label} id={id}>
					{name}
				</span>
				{kind === "many" ? (
					<fieldset aria-describedby={described || undefined} aria-labelledby={id} className={styles.choices}>
						{choices}
					</fieldset>
				) : (
					<Radio.Group
						{...shared}
						aria-labelledby={id}
						className={styles.choices ?? ""}
						onValueChange={(option) => onChange(String(option))}
						value={text}
					>
						{choices}
					</Radio.Group>
				)}
				{notes}
			</div>
		);
	}
	const control = () => {
		switch (kind) {
			case "long":
				return (
					<TextArea {...shared} id={id} onValueChange={(next) => onChange(String(next))} rows={3} value={text} />
				);
			case "slider":
				return (
					<input
						{...shared}
						aria-valuetext={t("sum", Number(text), unit)}
						className={styles.slider}
						id={id}
						max={max}
						min={min}
						onChange={(event) => onChange(event.target.value)}
						step={field.step ?? stepFor(min!, max!)}
						style={{ "--share": `${((Number(text) - min!) / (max! - min!)) * 100}%` } as CSSProperties}
						type="range"
						value={text}
					/>
				);
			case "date":
				return (
					<input
						{...shared}
						className={styles.native}
						id={id}
						onChange={(event) => onChange(event.target.value)}
						type="date"
						value={text}
					/>
				);
			case "one":
				return (
					<select
						{...shared}
						className={styles.native}
						id={id}
						onChange={(event) => onChange(event.target.value)}
						value={text}
					>
						<option value="">{t("choose")}</option>
						{options.map((option) => (
							<option key={option} value={option}>
								{option}
							</option>
						))}
					</select>
				);
			default:
				return (
					<Input
						{...shared}
						autoComplete="off"
						id={id}
						inputMode={kind === "number" ? "decimal" : undefined}
						onValueChange={(next) => onChange(next)}
						value={text}
					/>
				);
		}
	};
	return (
		<FieldLine.Root className={styles.field ?? ""} data-genui-field={field.id} data-wide={wide || undefined}>
			<label className={styles.label} htmlFor={id}>
				{name}
				{kind === "slider" ? <output className={styles.reads}>{t("sum", Number(text), unit)}</output> : null}
			</label>
			{control()}
			{notes}
		</FieldLine.Root>
	);
}

/** A slider's step where none was given: a round number, some twenty to two hundred of them; whole between whole ends. */
export function stepFor(min: number, max: number): number {
	const step = 10 ** Math.floor(Math.log10((max - min) / 20));
	const whole = Number.isInteger(min) && Number.isInteger(max) && max - min > 1;
	return whole ? Math.max(1, step) : step;
}

export function Actions({ part }: { readonly part: ActionsPart }) {
	const { t } = useMessages(messages);
	const { may, mayNot, pending, error, say } = useSay();
	const [pressed, setPressed] = useState<{ readonly name: string; readonly sent: boolean }>();
	const press = async (name: string) => {
		setPressed({ name, sent: false });
		setPressed((await say(name, [])) ? { name, sent: true } : undefined);
	};
	return (
		<section>
			<div className={styles.foot}>
				{part.buttons.map((name) => (
					<Button
						// The others wait: two quick presses are one message.
						disabled={!may || (pending && pressed?.name !== name)}
						hierarchy="secondary"
						key={name}
						onClick={() => press(name)}
						pending={pending && pressed?.name === name}
					>
						{name}
					</Button>
				))}
				<output className={styles.sent}>
					{pressed?.sent ? (
						<>
							<CheckIcon aria-hidden />
							{t("sentWords", pressed.name)}
						</>
					) : null}
				</output>
				{mayNot ? <span className={styles.quiet}>{t("mayNot")}</span> : null}
			</div>
			<ErrorLine text={error} />
		</section>
	);
}

/** Answered on the page: a pick says at once whether it is right, and why. */
export function Quiz({ part }: { readonly part: QuizPart }) {
	const { t } = useMessages(messages);
	const { title } = useDrawing();
	const { questions } = part;
	// Per question the option picked, -1 for none.
	const answer = useAnswer<number[]>(
		part,
		questions.map(() => -1),
		(value) =>
			Array.isArray(value) && value.length === questions.length && value.every(Number.isInteger)
				? (value as number[])
				: undefined,
	);
	const picks = answer.value;
	const right = questions.filter(({ answer }, at) => picks[at] === answer).length;
	const over = !picks.includes(-1);
	const id = useId();
	return (
		<section>
			<ol className={styles.quiz}>
				{questions.map(({ question, options, answer: correct, note }, at) => {
					const pick = picks[at]!;
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: a call's questions never change
						<li key={at}>
							<p className={styles.question} dir="auto" id={`${id}-${at}`}>
								{questions.length > 1 ? <span className={styles.count}>{at + 1}</span> : null}
								{question}
							</p>
							<fieldset aria-labelledby={`${id}-${at}`} className={styles.options}>
								{options.map((option, index) => {
									const verdict =
										pick < 0 ? undefined : index === correct ? "right" : index === pick ? "wrong" : "other";
									return (
										<button
											aria-disabled={pick >= 0 || undefined}
											className={styles.option}
											data-verdict={verdict}
											// biome-ignore lint/suspicious/noArrayIndexKey: a question's options never change
											key={index}
											onClick={() =>
												pick < 0 && answer.set(picks.map((each, other) => (other === at ? index : each)))
											}
											type="button"
										>
											<span className={styles.letter}>
												{verdict === "right" ? (
													<CheckIcon aria-hidden />
												) : verdict === "wrong" ? (
													<CloseIcon aria-hidden />
												) : (
													String.fromCharCode(65 + index)
												)}
											</span>
											<span className={styles.optionText} dir="auto">
												{option}
											</span>
											{verdict === "right" || verdict === "wrong" ? (
												<span className={styles.hidden}>
													{t(verdict)}
													{index === pick ? `, ${t("yourPick")}` : ""}
												</span>
											) : null}
										</button>
									);
								})}
							</fieldset>
							<output>
								{pick < 0 ? null : (
									<span className={styles.why} dir="auto">
										<b>{t(pick === correct ? "right" : "wrong")}.</b> {note}
									</span>
								)}
							</output>
						</li>
					);
				})}
			</ol>
			{over ? (
				<Foot
					label={t("sendScore")}
					missing={undefined}
					onSent={answer.setSent}
					said={() => [
						{ label: "", value: t("score", right, questions.length) },
						...questions.flatMap(({ question, options, answer: correct }, at) =>
							picks[at] === correct
								? []
								: [{ label: question, value: `${options[picks[at]!]} (${t("wrong")})` }],
						),
					]}
					sent={answer.sent}
					words={title === "" ? t("quiz") : ""}
				>
					<strong className={styles.score}>{t("score", right, questions.length)}</strong>
					{answer.sent ? null : (
						<Button density="compact" hierarchy="tertiary" onClick={() => answer.set(questions.map(() => -1))}>
							{t("again")}
						</Button>
					)}
				</Foot>
			) : null}
		</section>
	);
}
