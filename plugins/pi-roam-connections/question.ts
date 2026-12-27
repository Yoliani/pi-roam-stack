// A service's question, read from what its server sent: one choice with the options it offers, or a plain yes.
import { isRecord } from "./json.ts";

/** The choice of a question without any of its own. */
export const YES = "ALLOW_ONCE";

export interface Option {
	readonly value: string;
	readonly label: string;
}
export interface ServiceQuestion {
	/** What the agent wants to do, in Markdown. */
	readonly message: string;
	readonly title: string;
	/** What the service gets for a choice. */
	readonly content: (value: string) => { readonly [field: string]: string | boolean };
	/** One yes, one no, and every other answer, such as the lasting ones: together all the service offers. */
	readonly once: Option | undefined;
	readonly more: readonly Option[];
	readonly deny: Option | undefined;
	readonly values: readonly string[];
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function optionsOf(schema: Record<string, unknown>): Option[] {
	const { enum: values, enumNames: names, oneOf } = schema;
	if (Array.isArray(values))
		return values.flatMap((value, at) =>
			typeof value === "string" ? [{ value, label: (Array.isArray(names) && text(names[at])) || value }] : [],
		);
	if (Array.isArray(oneOf))
		return oneOf.flatMap((one) =>
			isRecord(one) && typeof one.const === "string"
				? [{ value: one.const, label: text(one.title) || one.const }]
				: [],
		);
	return [];
}

/** A question that only wants a yes. */
const yesOrNo = (message: string, title: string, content: { readonly [field: string]: boolean }): ServiceQuestion => ({
	message,
	title,
	content: () => content,
	once: { value: YES, label: "OK" },
	more: [],
	deny: undefined,
	values: [YES],
});

/** Throws for a question that isn't one choice: it can't be shown as buttons, so nobody is asked half of it. */
export function readQuestion(params: unknown): ServiceQuestion {
	const schema = isRecord(params) && isRecord(params.requestedSchema) ? params.requestedSchema : undefined;
	const fields = schema && isRecord(schema.properties) ? Object.entries(schema.properties) : [];
	const [field, about] = fields[0] ?? [];
	if (!isRecord(params) || (params.mode ?? "form") !== "form" || fields.length > 1)
		throw new Error("The service asked something Pi can't show");
	if (schema && !field) return yesOrNo(text(params.message), "", {});
	if (!field || !isRecord(about)) throw new Error("The service asked something Pi can't show");
	if (about.type === "boolean") return yesOrNo(text(params.message), text(about.title), { [field]: true });
	const options = optionsOf(about);
	if (options.length === 0) throw new Error("The service asked something Pi can't show");
	const lasts = ({ value }: Option) => value.endsWith("_ALWAYS");
	const isDeny = ({ value }: Option) => value.startsWith("DENY");
	const once =
		options.find(({ value }) => value === YES) ?? options.find((option) => !isDeny(option) && !lasts(option));
	const deny = options.find((option) => isDeny(option) && !lasts(option));
	return {
		message: text(params.message),
		title: text(about.title),
		content: (value) => ({ [field]: value }),
		once,
		more: options.filter((option) => option !== once && option !== deny),
		deny,
		values: options.map(({ value }) => value),
	};
}
