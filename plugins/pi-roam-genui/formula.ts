// The arithmetic of a form's results ("price * months"). A model wrote it, so it is read by this parser and never run:
// numbers, the form's fields by their ids, + - * / % ^, brackets and the functions below. Nothing else exists in it.

const FUNCTIONS: Readonly<Record<string, (...values: number[]) => number>> = {
	min: Math.min,
	max: Math.max,
	round: (value, digits = 0) => {
		const by = 10 ** Math.min(12, Math.max(0, Math.trunc(digits)));
		return Math.round(value * by) / by;
	},
	floor: Math.floor,
	ceil: Math.ceil,
	abs: Math.abs,
	sqrt: Math.sqrt,
};

/** Longer than any sum a person would check. It also bounds how deep the brackets go. */
const LONGEST = 300;
const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([\p{L}_][\p{L}\p{N}_]*)|([-+*/%^(),]))/uy;

export type Formula = {
	/** The fields it reads. */
	readonly ids: readonly string[];
	/** Its value, or `null` while a field has none or the sum has no finite answer. */
	readonly value: (of: (id: string) => number | null) => number | null;
};

type Sum = (of: (id: string) => number) => number;

/** Reads `text`; `undefined` for anything that is no sum. */
export function readFormula(text: string): Formula | undefined {
	const tokens = tokensOf(text);
	if (tokens === undefined) return undefined;
	const ids = new Set<string>();
	let at = 0;
	const next = () => tokens[at];
	const take = (token: string) => next() === token && ++at > 0;

	const sum = (): Sum | undefined => chain(product, ["+", "-"]);
	const product = (): Sum | undefined => chain(signed, ["*", "/", "%"]);
	function chain(part: () => Sum | undefined, signs: readonly string[]): Sum | undefined {
		let left = part();
		while (left !== undefined && signs.includes(next() ?? "")) {
			const sign = tokens![at++]!;
			const [one, two] = [left, part()];
			left = two && ((of) => apply(sign, one(of), two(of)));
		}
		return left;
	}
	function signed(): Sum | undefined {
		if (take("+")) return signed();
		if (!take("-")) return power();
		const of = signed();
		return of && ((ids) => -of(ids));
	}
	function power(): Sum | undefined {
		const base = single();
		if (base === undefined || !take("^")) return base;
		const exponent = signed();
		return exponent && ((of) => base(of) ** exponent(of));
	}
	function single(): Sum | undefined {
		const token = tokens![at++];
		if (token === undefined) return undefined;
		if (/^[\d.]/.test(token)) return () => Number(token);
		if (token === "(") {
			const inner = sum();
			return take(")") ? inner : undefined;
		}
		if (!/^[\p{L}_]/u.test(token)) return undefined;
		if (!take("(")) {
			ids.add(token);
			return (of) => of(token);
		}
		const call = Object.hasOwn(FUNCTIONS, token) ? FUNCTIONS[token] : undefined;
		const given: Sum[] = [];
		do {
			const each = sum();
			if (each === undefined) return undefined;
			given.push(each);
		} while (take(","));
		return take(")") && call !== undefined ? (of) => call(...given.map((each) => each(of))) : undefined;
	}

	const whole = sum();
	if (whole === undefined || at !== tokens.length) return undefined;
	return {
		ids: [...ids],
		value: (of) => {
			const values = new Map([...ids].map((id) => [id, of(id)]));
			if ([...values.values()].includes(null)) return null;
			const value = whole((id) => values.get(id)!);
			// `+ 0`: a zero never shows as "-0".
			return Number.isFinite(value) ? value + 0 : null;
		},
	};
}

function apply(sign: string, one: number, two: number): number {
	switch (sign) {
		case "+":
			return one + two;
		case "-":
			return one - two;
		case "*":
			return one * two;
		case "/":
			return one / two;
		default:
			return one % two;
	}
}

function tokensOf(text: string): string[] | undefined {
	const whole = text.trim();
	if (whole === "" || whole.length > LONGEST) return undefined;
	const tokens: string[] = [];
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < whole.length) {
		const found = TOKEN.exec(whole);
		if (found === null) return undefined;
		tokens.push(found[1] ?? found[2] ?? found[3]!);
	}
	return tokens;
}
