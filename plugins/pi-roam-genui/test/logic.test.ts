// The small rules: sums, secrets, what a press says, scales and sorting.
import assert from "node:assert/strict";
import { it } from "node:test";
import { readFormula } from "../formula.ts";
import { messageOf } from "../say.ts";
import { pathOf, scaleOf, share, shownLabels } from "../scale.ts";
import { asksSecret } from "../secrets.ts";
import { readComposed, type TablePart } from "../spec.ts";

const result = (text: string, values: Record<string, number | null> = {}) =>
	readFormula(text)?.value((id) => values[id] ?? null);

it("a formula calculates as on paper", () => {
	assert.equal(result("2 + 3 * 4"), 14);
	assert.equal(result("(2 + 3) * 4"), 20);
	assert.equal(result("2 ^ 3 ^ 2"), 512);
	assert.equal(result("-2 ^ 2"), -4);
	assert.equal(result("7 % 4 - -1"), 4);
	assert.equal(result("round(price * 1.21, 2)", { price: 9.99 }), 12.09);
	assert.equal(result("max(a, b, 3) / min(a, b)", { a: 1, b: 2 }), 3);
	assert.equal(result("año * 2", { año: 4 }), 8);
	assert.equal(Object.is(result("0 * -1"), 0), true, "never -0");
});

it("a formula without an answer has none", () => {
	assert.equal(result("a + 1"), null, "a field is empty");
	assert.equal(result("1 / 0"), null);
	assert.equal(result("sqrt(0 - 1)"), null);
});

it("a formula is only a sum", () => {
	for (const text of [
		"",
		"1 +",
		"(1",
		"1 2",
		"a.b",
		"a['b']",
		"alert(1)",
		"constructor(1)",
		"toString()",
		"max()",
		"1; 2",
		"a = 1",
		"`x`",
		"(".repeat(200),
		"1+".repeat(500) + 1,
	])
		assert.equal(readFormula(text), undefined, text.slice(0, 20));
});

it("knows a secret when it is asked for", () => {
	for (const words of [
		"Password",
		"your pass-word",
		"API key",
		"apiKey",
		"OPENAI_API_KEY",
		"Access token",
		"Token",
		"Client secret",
		"PIN",
		"CVV",
		"One-time code",
		"Verification code",
		"Recovery phrase",
		"Card number",
		"Contraseña",
		"Clave de acceso",
		"Clave API",
		"Código de verificación",
		"Número de tarjeta",
		"Passwort",
		"Mot de passe",
		"Senha",
		"パスワード",
		"Пароль",
	])
		assert.equal(asksSecret(words), true, words);
	for (const words of [
		"Name",
		"Postal code",
		"Código postal",
		"Palabra clave",
		"Keyword",
		"Tokens a month",
		"Colour code",
		"Key date",
		"Spinning",
		"Passengers",
		"Compass",
		"Card colour",
	])
		assert.equal(asksSecret(words), false, words);
});

it("a press says what the person saw", () => {
	assert.equal(
		messageOf("Which one?", [{ label: "", value: "Postal parcel" }], "Shipping"),
		"Shipping: Which one?\nPostal parcel",
	);
	assert.equal(
		messageOf(
			"Book it",
			[
				{ label: "People", value: "8" },
				{ label: "Roasts", value: ["Light", "Dark"] },
			],
			"",
		),
		"Book it\nPeople: 8\nRoasts:\n- Light\n- Dark",
	);
	assert.equal(messageOf("Retry", [], "Retry"), "Retry");
	assert.equal(messageOf("", [{ label: "A", value: "1" }], ""), "A: 1");
	assert.equal(messageOf("/deploy now", [], ""), "“/deploy now”", "never a command");
	assert.equal(messageOf("", [{ label: "", value: "/compact" }], ""), "“/compact”");
});

it("an axis has round ticks around its values", () => {
	assert.deepEqual(scaleOf(22, 66, false).ticks, [0, 20, 40, 60, 80]);
	assert.equal(scaleOf(288, 352, false).from, 280);
	assert.equal(scaleOf(288, 352, true).from, 0);
	assert.deepEqual(scaleOf(-5, 5, true).ticks, [-5, 0, 5]);
	assert.deepEqual(scaleOf(0, 0, true), { from: 0, to: 1, step: 0.5, ticks: [0, 0.5, 1] });
	for (const [low, high] of [
		[7, 7],
		[-3, -3],
		[1e-9, 2e-9],
		[0.1, 0.3],
		[1e14, 1e15],
	] as const) {
		const scale = scaleOf(low, high, false);
		assert.ok(scale.from <= low && scale.to >= high && scale.ticks.length <= 8, `${low} to ${high}`);
		assert.ok(share(scale, low) >= 0 && share(scale, high) <= 100);
	}
});

it("a line breaks where a value is missing", () => {
	assert.equal(
		pathOf(
			[1, 2, null, 3],
			(at) => at,
			(value) => value,
		),
		"M0.000 1.000L1.000 2.000M3.000 3.000",
	);
	assert.deepEqual(shownLabels(3, 4), [0, 1, 2]);
	assert.deepEqual(shownLabels(100, 4), [0, 33, 66, 99]);
});

it("reads a table whose cells carry a tone", () => {
	const table = readComposed({
		items: [
			{
				type: "table",
				rows: [
					[
						{ text: "Down", tone: "bad" },
						{ text: "?", tone: "x" },
					],
				],
			},
		],
	}).items[0] as TablePart;
	assert.deepEqual(
		table.rows[0]!.map(({ text, tone }) => [text, tone]),
		[
			["Down", "bad"],
			["?", undefined],
		],
	);
});
