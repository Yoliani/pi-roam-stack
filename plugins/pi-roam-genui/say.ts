// What a press sends: the person's message. It holds only what they saw, the button's words and what they filled in, so
// nothing an agent wrote speaks for them unseen.

/** A line of an answer; several values go one below the other. */
export type Said = { readonly label: string; readonly value: string | readonly string[] };

/** The message of a press: the button's or the question's words, what was picked or filled in, and the drawing's title. */
export function messageOf(words: string, said: readonly Said[], title: string): string {
	const lines = said.map(({ label, value }) => {
		if (typeof value === "string") return label === "" ? value : `${label}: ${value}`;
		const each = value.map((one) => `- ${one}`).join("\n");
		return label === "" ? each : `${label}:\n${each}`;
	});
	const head = title === "" || title === words ? words : words === "" ? title : `${title}: ${words}`;
	const text = [head, ...lines].filter((line) => line !== "").join("\n");
	// Pi reads a message that begins with a slash as a command.
	return text.replace(/^\/.*/, "“$&”");
}
