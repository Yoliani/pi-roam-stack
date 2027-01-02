// Which parts of a session's second line show, where it has no room for all. CSS can't say it: a part that goes must
// leave no room behind, while what stands after it stays (the checks' dot after a pull request's number). So the line is
// measured, and only when its width, its words or its font change: no timer, and nothing at rest.
//
// They go in this order: the word of Back, the count of other pull requests, the number, what the session does (first by
// its ellipsis, which is the stylesheet's), then Back's sign, the pull request's, and what it does. "Needs you" and the
// machine stay; where not even the two fit, the machine's word goes by the stylesheet. What is named in the line's
// `data-off` is out of sight there and still read (machines.module.css).

import { useLayoutEffect, useRef } from "react";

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

/** Sets what of `line` is off. */
export function fit(line: HTMLElement): void {
	const style = getComputedStyle(line);
	const room = wide(line) - number(style.paddingLeft) - number(style.paddingRight);
	// Not laid out: nothing to say.
	if (room <= 0) return;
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
	const said = [...off].join(" ");
	// Written only when it differs, so that a line that stays is not drawn again.
	if ((line.dataset.off ?? "") !== said) line.dataset.off = said;
}

let sizes: ResizeObserver | undefined;
const lineOf = (element: Element) => element.closest<HTMLElement>("[data-session-detail]");

/**
 * The ref of a second line, which keeps it fitted. `probe` is an element in it whose size is its font's alone, so that
 * another font is noticed too.
 */
export function useFitted() {
	const line = useRef<HTMLDivElement>(null);
	const probe = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		const at = line.current;
		const font = probe.current;
		if (at === null || font === null) return;
		sizes ??= new ResizeObserver((entries) => {
			for (const each of new Set(entries.map(({ target }) => lineOf(target)))) if (each !== null) fit(each);
		});
		sizes.observe(at);
		sizes.observe(font);
		// Its words and parts come and change later, such as a pull request's.
		const changes = new MutationObserver(() => fit(at));
		changes.observe(at, { childList: true, characterData: true, subtree: true });
		fit(at);
		return () => {
			sizes?.unobserve(at);
			sizes?.unobserve(font);
			changes.disconnect();
		};
	}, []);
	return { line, probe };
}
