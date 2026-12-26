// Which forms of a value are hidden in a command's output, and what the threat model says is not. Pure.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hide } from "../hide.ts";

const TOKEN = "demo_live_4f7A1c9E2b/Xy+Zw==";
const KEY_FILE = [
	"-----BEGIN PRIVATE KEY-----",
	"bm90LWEtcmVhbC1rZXktZmlyc3QtbGluZS1hYmNkZWZnaGlqa2xtbm9wcXJzdHV2",
	"bm90LWEtcmVhbC1rZXktc2Vjb25kLWxpbmUtMDEyMzQ1Njc4OWFiY2RlZmdoaWpr",
	"c2hvcnQtZW5k",
	"-----END PRIVATE KEY-----",
	"",
].join("\n");

const hidden = (text: string, value = TOKEN) => hide(text, [{ name: "KEY", value }]);
const b64 = (text: string) => Buffer.from(text).toString("base64");

/** No `length` characters in a row of `value` are left in `text`. */
function gone(text: string, value: string, length = 12) {
	const left = text.toLowerCase().replace(/\s/g, "");
	const all = value.toLowerCase().replace(/\s/g, "");
	for (let at = 0; at + length <= all.length; at++)
		assert.ok(!left.includes(all.slice(at, at + length)), `left in: ${text}`);
}

describe("a value in a command's output", () => {
	it("is hidden as it is, wherever it stands, and nothing else is", () => {
		assert.equal(hidden(`token=${TOKEN}; ok`), "token=[hidden KEY]; ok");
		assert.equal(hidden(`${TOKEN}${TOKEN}`), "[hidden KEY]");
		assert.equal(hidden("Bearer demo_live\n31 payments"), "Bearer demo_live\n31 payments");
	});

	it("is hidden in the forms programs print it in", () => {
		const forms = {
			base64: b64(TOKEN),
			"base64 with a line break": b64(`${TOKEN}\n`),
			"base64 for addresses": Buffer.from(TOKEN).toString("base64url"),
			hexadecimal: Buffer.from(TOKEN).toString("hex"),
			"hexadecimal in capitals": Buffer.from(TOKEN).toString("hex").toUpperCase(),
			address: encodeURIComponent(TOKEN),
			"address in small letters": encodeURIComponent(TOKEN).toLowerCase(),
			JSON: JSON.stringify(TOKEN).slice(1, -1).replaceAll("/", "\\/"),
			capitals: TOKEN.toUpperCase(),
			"one character a line": [...TOKEN].join("\n"),
			spaced: [...TOKEN].join(" "),
			coloured: `\u001b[31m${TOKEN.slice(0, 9)}\u001b[0m${TOKEN.slice(9)}`,
		};
		for (const [form, text] of Object.entries(forms))
			assert.equal(hidden(`<${text}>`).replace(/=*>$/, ">"), "<[hidden KEY]>", form);
	});

	it("is hidden inside a longer text's base64, at every offset", () => {
		for (const user of ["", "a", "ab", "abc", "user@example.com:"]) {
			const text = hidden(`Authorization: Basic ${b64(`${user}${TOKEN}`)}`);
			assert.match(text, /\[hidden KEY\]/);
			for (const piece of [b64(TOKEN), b64(` ${TOKEN}`), b64(`  ${TOKEN}`)]) gone(text, piece.slice(4, -4));
		}
	});

	it("is hidden in a dump of its bytes", () => {
		const bytes = Buffer.from(TOKEN);
		const rows = [0, 16].map((from) => {
			const row = bytes.subarray(from, from + 16);
			const pairs = row.toString("hex").match(/.{1,4}/g)!;
			return `${from.toString(16).padStart(8, "0")}: ${pairs.join(" ").padEnd(40)} ${row.toString("latin1")}`;
		});
		const text = hidden(rows.join("\n"));
		gone(text, bytes.toString("hex"), 24);
		gone(text, TOKEN);
	});

	it("of several lines is hidden whole, by its lines and by a piece of one", () => {
		const [, first, second, last] = KEY_FILE.split("\n") as [string, string, string, string];
		assert.equal(
			hidden(KEY_FILE, KEY_FILE),
			"-----BEGIN PRIVATE KEY-----\n[hidden KEY]\n-----END PRIVATE KEY-----\n",
		);
		assert.equal(hidden(`1: ${second}`, KEY_FILE), "1: [hidden KEY]");
		assert.equal(hidden(`…${first.slice(20, 40)}…`, KEY_FILE), "…[hidden KEY]…");
		assert.equal(hidden(last, KEY_FILE), "[hidden KEY]");
		const json = hidden(JSON.stringify({ key: KEY_FILE }), KEY_FILE);
		for (const line of [first, second, last]) gone(json, line);
		gone(hidden(b64(KEY_FILE).replace(/(.{76})/g, "$1\n"), KEY_FILE), b64(KEY_FILE).slice(0, -4));
	});

	it("leaves a key file's first and last line alone: they are in every key", () => {
		const other = "-----BEGIN PRIVATE KEY-----\n(another)\n-----END PRIVATE KEY-----";
		assert.equal(hidden(other, KEY_FILE), other);
	});

	it("shorter than 12 characters is hidden whole, as it stands", () => {
		assert.equal(hidden("pin 4711-ab, PIN 4711-AB", "4711-ab"), "pin [hidden KEY], PIN [hidden KEY]");
		assert.equal(hidden("late step", "test"), "late step", "not across a space");
		assert.equal(hidden("4711 47", "4711"), "[hidden KEY] 47");
	});

	it("names the key it belongs to", () => {
		const keys = [
			{ name: "FIRST", value: "first-demo-value-1" },
			{ name: "SECOND", value: "second-demo-value-2" },
		];
		assert.equal(hide("first-demo-value-1 second-demo-value-2", keys), "[hidden FIRST] [hidden SECOND]");
	});

	it("is not recognised in the forms the threat model names", () => {
		const unseen = [[...TOKEN].reverse().join(""), TOKEN.slice(0, 11), [...TOKEN].join("-"), b64(b64(TOKEN))];
		for (const text of unseen) assert.equal(hidden(text), text);
	});
});
