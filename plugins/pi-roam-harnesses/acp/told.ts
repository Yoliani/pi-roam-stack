// What a harness's `session/update` says of a tool call, read alike from every harness: its changes, its output and why
// it failed, wherever the harness puts them.

import { asList, asRecord, asText, type Json } from "./acp.ts";

/** What a call's content says: its texts, and each change as its file with the lines taken out and put in. */
export function contentOf(content: unknown): string {
	return asList(content)
		.map((one) => (one.type === "diff" ? diffOf(one) : asText(asRecord(one.content).text)))
		.filter((text) => text !== "")
		.join("\n");
}

/** The changes alone. */
export const changesOf = (content: unknown): string =>
	asList(content)
		.filter(({ type }) => type === "diff")
		.map(diffOf)
		.join("\n");

function diffOf({ path, oldText, newText }: Json): string {
	const lines = (text: string, sign: string) =>
		text === ""
			? []
			: text
					.replace(/\n$/, "")
					.split("\n")
					.map((line) => `${sign} ${line}`);
	return [asText(path), ...lines(asText(oldText), "-"), ...lines(asText(newText), "+")].join("\n");
}

/** A command's further output, which Codex's adapter tells beside the content, piece by piece. */
export const terminalOf = ({ _meta }: Json): string => asText(asRecord(asRecord(_meta).terminal_output_delta).data);

/** The output of a call that tells it only in its raw form: a text, an MCP call's result, or why it failed. */
export function rawOutputOf({ rawOutput }: Json): string {
	if (typeof rawOutput === "string") return rawOutput;
	const { result, error } = asRecord(rawOutput);
	const said = asList(asRecord(result).content)
		.map(({ text }) => asText(text))
		.filter((text) => text !== "")
		.join("\n");
	return said || asText(error) || asText(asRecord(error).message);
}
