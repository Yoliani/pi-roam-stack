// A file's patch as GitHub gives it (hunks, no head), read into the rows a diff draws.

export type DiffRow =
	| { readonly kind: "hunk"; readonly text: string }
	| {
			readonly kind: "same" | "add" | "remove";
			readonly text: string;
			readonly old?: number;
			readonly new?: number;
			/** Where the line is in its side's text, which is coloured whole. */
			readonly at: number;
	  };

export type Patch = {
	readonly rows: readonly DiffRow[];
	/** The lines there before (the removed ones), and the lines there now. */
	readonly before: readonly string[];
	readonly now: readonly string[];
};

export function readPatch(patch: string): Patch {
	const rows: DiffRow[] = [];
	const before: string[] = [];
	const now: string[] = [];
	let old = 0;
	let fresh = 0;
	for (const line of patch.split("\n")) {
		const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
		const text = line.slice(1);
		if (hunk !== null) {
			old = Number(hunk[1]);
			fresh = Number(hunk[2]);
			rows.push({ kind: "hunk", text: line });
		} else if (line.startsWith("+")) rows.push({ kind: "add", text, new: fresh++, at: now.push(text) - 1 });
		else if (line.startsWith("-")) rows.push({ kind: "remove", text, old: old++, at: before.push(text) - 1 });
		else if (line.startsWith(" "))
			rows.push({ kind: "same", text, old: old++, new: fresh++, at: now.push(text) - 1 });
		// "\ No newline at end of file" says nothing worth a row.
	}
	return { rows, before, now };
}
