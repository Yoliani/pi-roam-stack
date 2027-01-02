// Which parts of a session's second line show, where it has no room for all. CSS can't say it: a part that goes must
// leave no room behind, while what stands after it stays (the checks' dot after a pull request's number). So the line is
// measured, and only when its width, its words or its font change: no timer, and nothing at rest.
//
// Lines are measured only where the browser has just laid the page out itself and not yet painted it: in a
// ResizeObserver's answer. A size read at any other time lays the page out ahead of the browser, and with many rows that
// costs a pass over all their styles. All lines of an answer are read first, and only then written.
//
// The observer looks through all it observes at every frame the page draws, also one for a working sign. So it observes
// no line that is fitted: only each sidebar, whose width all its lines follow, one probe for the font, and a line until
// it has been measured, again when its words change.
//
// They go in this order: the word of Back, the count of other pull requests, the number, what the session does (first by
// its ellipsis, which is the stylesheet's), then Back's sign, the pull request's, and what it does. "Needs you" and the
// machine stay; where not even the two fit, the machine's word goes by the stylesheet. What is named in the line's
// `data-off` is out of sight there and still read (machines.module.css).

import { useLayoutEffect, useRef } from "react";
import styles from "./machines.module.css";

const number = (value: string) => Number.parseFloat(value) || 0;
const wide = (element: Element | null | undefined) => element?.getBoundingClientRect().width ?? 0;
/** How wide the words of `element` are whole, however little of them has room. */
function words(element: Element | null | undefined): number {
	if (element == null) return 0;
	const range = document.createRange();
	range.selectNodeContents(element);
	return range.getBoundingClientRect().width;
}
/** The widths of `parts` side by side, `gap` apart. */
const beside = (gap: number, ...parts: readonly number[]) =>
	parts.reduce((sum, part) => sum + part, 0) + gap * Math.max(0, parts.length - 1);

/** The width each line, sidebar and the probe had when last looked at. */
const widths = new WeakMap<Element, number>();

/** What of `line` is to be off, by what is there now; `undefined`: nothing to say of it. Only reads. */
function measure(line: HTMLElement): string | undefined {
	// Nothing that could go: such a line, mostly one that isn't shown, is not worth a layout.
	if (line.querySelector(":scope > [data-rest] > *") === null) return line.dataset.off === undefined ? undefined : "";
	const own = wide(line);
	// Not laid out yet: the observer says when it is.
	if (own === 0) return;
	const style = getComputedStyle(line);
	const room = own - number(style.paddingLeft) - number(style.paddingRight);
	const flag = line.querySelector(":scope > [data-session-status]");
	const doing = line.querySelector(":scope > [data-rest] > span:not([data-snooze-back])");
	const badge = line.querySelector(":scope > [data-rest] > [data-pull-badge]");
	const back = line.querySelector(":scope > [data-rest] > [data-snooze-back]");
	const machine = line.querySelector(":scope > [data-on-machine]");
	/** With the space after it; nothing for a part that isn't there. */
	const spaced = (part: Element | null, width: number) =>
		part === null ? 0 : width + number(getComputedStyle(part).marginInlineEnd);

	const [pull, ...counts] = badge?.querySelectorAll(":scope > span:not([data-checks])") ?? [];
	const signs = [...(badge?.children ?? [])].filter((part) => part !== pull && !counts.includes(part)).map(wide);
	const badgeGap = badge === null ? 0 : number(getComputedStyle(badge).columnGap);
	const badgeWide = (withNumber: boolean, withCount: boolean) =>
		beside(badgeGap, ...signs, ...(withNumber && pull ? [words(pull)] : []), ...(withCount ? counts.map(words) : []));
	const backSign = wide(back?.querySelector(":scope > svg"));
	const backGap = back === null ? 0 : number(getComputedStyle(back).columnGap);
	const backWide = (withWord: boolean) =>
		withWord ? beside(backGap, backSign, words(back?.querySelector(":scope > span"))) : backSign;
	const whole = words(doing);
	const cut = doing === null ? 0 : Math.min(whole, 3 * number(getComputedStyle(doing).fontSize));
	let named = 0;
	if (machine !== null) {
		const gap = number(getComputedStyle(machine).columnGap);
		const [name, state] = machine.querySelectorAll(":scope > span > span");
		const most = name === undefined ? 0 : number(getComputedStyle(name).maxInlineSize) || Number.POSITIVE_INFINITY;
		named = beside(gap, wide(machine.querySelector(":scope > svg")), Math.min(words(name), most) + words(state));
	}
	const taken = spaced(flag, wide(flag)) + named;

	const steps: readonly { readonly off?: string; readonly doing: number }[] = [
		{ doing: whole },
		{ off: "word", doing: whole },
		{ off: "count", doing: whole },
		{ off: "number", doing: whole },
		{ doing: cut },
		{ off: "back", doing: cut },
		{ off: "badge", doing: cut },
		{ off: "doing", doing: 0 },
	];
	const off = new Set<string>();
	for (const step of steps) {
		if (step.off !== undefined) off.add(step.off);
		const need =
			taken +
			(off.has("doing") ? 0 : spaced(doing, step.doing)) +
			(off.has("badge") ? 0 : spaced(badge, badgeWide(!off.has("number"), !off.has("count")))) +
			(off.has("back") ? 0 : spaced(back, backWide(!off.has("word"))));
		// A hundredth for the adding up.
		if (need <= room + 0.01) break;
	}
	widths.set(line, own);
	return [...off].join(" ");
}

/** The lines whose words changed, to be measured whatever their width. */
const changed = new WeakSet<Element>();
/** The lines that stand, by the sidebar they are in. */
const rails = new Map<Element, Set<HTMLElement>>();
let sizes: ResizeObserver | undefined;
/** Of no words of its own, and as large as the lines' font makes it (`.probe`): one for the page. */
let probe: HTMLElement | undefined;

/** Measures every line that the answer `entries` says may need it, and only then writes what differs. */
function fitAll(entries: readonly ResizeObserverEntry[]): void {
	const lines = new Set<HTMLElement>();
	const all = (of: Iterable<HTMLElement>) => {
		for (const line of of) {
			changed.add(line);
			lines.add(line);
		}
	};
	for (const { target, contentRect } of entries) {
		const inside = rails.get(target);
		if (inside === undefined && target !== probe) {
			lines.add(target as HTMLElement);
			continue;
		}
		const was = widths.get(target);
		widths.set(target, contentRect.width);
		// An observer starts by saying the width there is, which changes nothing; nor does a change of height.
		if (was === undefined || Math.abs(was - contentRect.width) <= 0.02) continue;
		if (inside === undefined) for (const each of rails.values()) all(each);
		else all(inside);
	}
	const said = [...lines].map((line) => {
		// One that still has the width it was measured at, with the same words and font, is not measured again.
		const again = changed.delete(line) || Math.abs((widths.get(line) ?? -1) - wide(line)) > 0.02;
		return [line, again ? measure(line) : line.dataset.off] as const;
	});
	for (const [line, off] of said) {
		// One that isn't shown is observed until it is; one with nothing to fit, or fitted, needs no watching.
		if (off === undefined && line.querySelector(":scope > [data-rest] > *") !== null) sizes?.observe(line);
		else sizes?.unobserve(line);
		// Written only when it differs, so that a line that stays is not drawn again.
		if (off !== undefined && (line.dataset.off ?? "") !== off) line.dataset.off = off;
	}
}

/** Keeps `line` fitted until the returned function ends it. */
function keepFitted(line: HTMLElement): () => void {
	sizes ??= new ResizeObserver(fitAll);
	const observer = sizes;
	if (probe?.isConnected !== true) {
		probe = document.createElement("i");
		probe.className = styles.probe ?? "";
		probe.setAttribute("aria-hidden", "true");
		document.body.append(probe);
		observer.observe(probe);
	}
	const rail = line.closest("[data-coding-rail]") ?? document.body;
	let inside = rails.get(rail);
	if (inside === undefined) {
		inside = new Set();
		rails.set(rail, inside);
		observer.observe(rail);
	}
	inside.add(line);
	// Each observation starts by answering with the size there is, before the next paint.
	const look = () => {
		changed.add(line);
		observer.unobserve(line);
		observer.observe(line);
	};
	look();
	// Its words and parts come and change later, such as a pull request's.
	const changes = new MutationObserver(look);
	changes.observe(line, { childList: true, characterData: true, subtree: true });
	return () => {
		changes.disconnect();
		observer.unobserve(line);
		inside.delete(line);
		if (inside.size > 0 || rails.get(rail) !== inside) return;
		rails.delete(rail);
		widths.delete(rail);
		observer.unobserve(rail);
	};
}

/** The ref of a second line, which keeps it fitted. */
export function useFitted() {
	const line = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => (line.current === null ? undefined : keepFitted(line.current)), []);
	return line;
}
