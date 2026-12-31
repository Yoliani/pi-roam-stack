// How many pages a PDF has, without a PDF library: its page tree's root says it, as `/Type /Pages … /Count 12`. Newer
// files keep that inside compressed object streams, which the browser itself can inflate. It is a count to show, so
// where a file says it in another way, or is encrypted, there is none.

/** The most object streams inflated, and the most text of one looked at. */
const STREAMS = 200;
const INFLATED = 4_000_000;

export async function pagesOf(bytes: Uint8Array<ArrayBuffer>): Promise<number | undefined> {
	const text = new TextDecoder("latin1").decode(bytes);
	if (!text.startsWith("%PDF-") || /\/Encrypt\b/.test(text)) return undefined;
	let most = countIn(text);
	let left = STREAMS;
	for (const found of text.matchAll(/\/ObjStm\b[\s\S]{0,400}?stream\r?\n/g)) {
		if (left-- === 0) break;
		const from = found.index + found[0].length;
		const end = text.indexOf("endstream", from);
		if (end < 0) break;
		// Its length stands in its dictionary, or in an object of its own: then only the line's end is taken off.
		const about = text.slice(Math.max(0, text.lastIndexOf("<<", found.index)), from);
		const length = Number(/\/Length\s+(\d+)(?!\d|\s+\d+\s+R)/.exec(about)?.[1] ?? Number.POSITIVE_INFINITY);
		const to = from + length <= end ? from + length : from + text.slice(from, end).replace(/\r?\n$/, "").length;
		most = Math.max(most, countIn(await inflated(bytes.subarray(from, to))));
	}
	return most > 0 ? most : undefined;
}

/** How far a page tree's node is looked at on each side of its type. */
const NODE = 20_000;

/** The largest count of a page tree's node in `text`: its root's. */
function countIn(text: string): number {
	let most = 0;
	for (const { index } of text.matchAll(/\/Type\s*\/Pages\b/g)) {
		const before = text.slice(Math.max(0, index - NODE), index);
		const after = text.slice(index, index + NODE);
		const node = before.slice(Math.max(0, before.lastIndexOf("<<"))) + after.split(">>", 1)[0];
		most = Math.max(most, Number(/\/Count\s+(\d{1,6})\b/.exec(node)?.[1] ?? 0));
	}
	return most;
}

async function inflated(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
	const decoder = new TextDecoder("latin1");
	let text = "";
	try {
		const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
		for (let part = await reader.read(); !part.done; part = await reader.read()) {
			text += decoder.decode(part.value, { stream: true });
			if (text.length > INFLATED) {
				await reader.cancel();
				break;
			}
		}
	} catch {
		// Another filter, or broken: it says nothing.
	}
	return text;
}
