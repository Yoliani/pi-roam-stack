// A selected stretch of a drawn message as plain text: its lists, tables and code written out as the agent would write
// them, its buttons, times and other controls left out. The page's own text of a selection loses all of that.

/** Parts of a message that are no words of its writer. A mention's chip is a button, and is. */
const CONTROLS = [
	"button:not([data-mention-copy])",
	"time",
	"style",
	"script",
	"svg",
	"[aria-hidden=true]",
	"[data-code-snippet] > :first-child:not(:has(pre)):not(:last-child)",
	"[data-transcript-sender]",
	"[data-transcript-answer-foot]",
	"[data-transcript-actions]",
	"[data-transcript-note]",
].join(",");

export const isControl = (element: Element): boolean => element.matches(CONTROLS);

/** The text nodes of `root` that are its writer's words, in order. */
export function wordsOf(root: Element): Text[] {
	const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) =>
		node instanceof Element
			? isControl(node)
				? NodeFilter.FILTER_REJECT
				: NodeFilter.FILTER_SKIP
			: NodeFilter.FILTER_ACCEPT,
	);
	const nodes: Text[] = [];
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) nodes.push(node as Text);
	return nodes;
}

/** Where `range` starts and ends in `node`; none where it holds nothing of it. */
export function partOf(node: Text, range: Range): { readonly from: number; readonly to: number } | undefined {
	if (!range.intersectsNode(node)) return undefined;
	const from = node === range.startContainer ? range.startOffset : 0;
	const to = node === range.endContainer ? range.endOffset : node.length;
	return from < to ? { from, to } : undefined;
}

/** What `range` holds of `root`, as text. */
export function readable(root: Element, range: Range): string {
	let text = "";
	/** Whether the next words start a line, and with what: a list item's mark. */
	let newLine = false;
	let mark = "";
	const block = () => {
		newLine = true;
	};
	const put = (words: string) => {
		if (words === "") return;
		if (text !== "" && newLine) text = `${text.trimEnd()}\n`;
		newLine = false;
		text += mark + words;
		mark = "";
	};
	const walk = (node: Node): void => {
		if (node instanceof Text) {
			const part = partOf(node, range);
			if (part === undefined) return;
			const words = node.data.slice(part.from, part.to);
			const parent = node.parentElement;
			if (parent !== null && getComputedStyle(parent).whiteSpace.startsWith("pre")) put(words);
			else {
				const spaced = words.replace(/\s+/g, " ");
				put(text === "" || newLine || /\s$/.test(text) ? spaced.trimStart() : spaced);
			}
			return;
		}
		if (!(node instanceof Element) || isControl(node) || !range.intersectsNode(node)) return;
		const within = () => {
			for (const child of node.childNodes) walk(child);
		};
		if (node.localName === "br") put("\n");
		else if (node.localName === "math") put(node.querySelector("annotation")?.textContent ?? node.textContent ?? "");
		else if (node.localName === "pre") {
			const before = text;
			block();
			const at = text.length;
			within();
			const code = text.slice(at);
			// A part of one line stays as it is; more is code in a block of its own.
			if (code.trim().includes("\n"))
				text = `${before.trimEnd()}${before === "" ? "" : "\n"}\`\`\`\n${code.trim()}\n\`\`\``;
			block();
		} else if (node.localName === "code" && node.closest("pre") === null) {
			const before = text;
			put("`");
			const opened = text.length;
			within();
			text = text.length === opened ? before : `${text}\``;
		} else if (node.localName === "td" || node.localName === "th") {
			if (node.previousElementSibling !== null && !newLine && text !== "") put(" | ");
			within();
		} else if (node.localName === "li") {
			block();
			// Only an item selected from its start is an item; a few words out of one are just words.
			if (startsWith(node, range)) mark = markOf(node);
			within();
			mark = "";
			block();
		} else {
			const { display } = getComputedStyle(node);
			const inline = display.startsWith("inline") || display === "contents";
			if (!inline) block();
			within();
			if (!inline) block();
		}
	};
	walk(root);
	return text.trim();
}

/** Whether `range` holds the first word of `item`. */
function startsWith(item: Element, range: Range): boolean {
	const first = wordsOf(item).find((node) => node.data.trim() !== "");
	if (first === undefined) return false;
	const part = partOf(first, range);
	return part !== undefined && first.data.slice(0, part.from).trim() === "";
}

function markOf(item: Element): string {
	const list = item.parentElement;
	if (!(list instanceof HTMLOListElement)) return "- ";
	const items = [...list.children].filter((child) => child.localName === "li");
	return `${list.start + items.indexOf(item)}. `;
}
