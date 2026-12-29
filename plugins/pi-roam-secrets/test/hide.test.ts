// Which forms of a value are hidden in a command's output, and what the threat model says is not. Pure.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hide } from "../hide.ts";
import { VALUE_MIN } from "../rules.ts";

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
	it("is hidden as it is, wherever it stands, and nothing else is", async () => {
		assert.equal(await hidden(`token=${TOKEN}; ok`), "token=[hidden KEY]; ok");
		assert.equal(await hidden(`${TOKEN}${TOKEN}`), "[hidden KEY]");
		assert.equal(await hidden("Bearer demo_live\n31 payments"), "Bearer demo_live\n31 payments");
	});

	it("is hidden in the forms programs print it in", async () => {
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
			assert.equal((await hidden(`<${text}>`)).replace(/=*>$/, ">"), "<[hidden KEY]>", form);
	});

	it("is hidden however an address encodes it: each kind of program leaves other symbols as they are", async () => {
		const value = "a!B*c~D'e(F)g h/i+j%k";
		const encoders = {
			URLSearchParams: (text: string) => new URLSearchParams({ p: text }).toString().slice(2),
			encodeURIComponent,
			"Go, Python": (text: string) =>
				encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`),
			"every character": (text: string) => Buffer.from(text).toString("hex").replace(/../g, "%$&"),
			"a slash and a space of their own": (text: string) =>
				encodeURIComponent(text).replaceAll("%2F", "/").replaceAll("%20", "+"),
		};
		for (const [encoder, encoded] of Object.entries(encoders)) {
			assert.equal(await hidden(`?p=${encoded(value)}&q=1`, value), "?p=[hidden KEY]&q=1", encoder);
			assert.equal(await hidden(`?p=${encoded("a!b*c1D2")}&q=1`, "a!b*c1D2"), "?p=[hidden KEY]&q=1", encoder);
			assert.equal(await hidden(`?p=${encoded(TOKEN)}&q=1`), "?p=[hidden KEY]&q=1", encoder);
		}
		assert.equal(await hidden("100%25 of 3%2B4 %zz %"), "100%25 of 3%2B4 %zz %");
	});

	it("is hidden however HTML or a program's string writes its signs", async () => {
		const value = `Ab1=Cd2'Ef3"é/&<G+h%4\\n`;
		const signs = (write: (code: number) => string) => (text: string) =>
			text.replace(/[^A-Za-z0-9]/g, (sign) => write(sign.charCodeAt(0)));
		const hex = (code: number, width: number) => code.toString(16).padStart(width, "0");
		const writers = {
			"HTML, hexadecimal": signs((code) => `&#x${hex(code, 0).toUpperCase()};`),
			"HTML, decimal": signs((code) => `&#${code};`),
			"HTML, as Handlebars writes it": (text: string) =>
				text.replace(
					/[&<>"'`=]/g,
					(sign) =>
						({
							"&": "&amp;",
							"<": "&lt;",
							">": "&gt;",
							'"': "&quot;",
							"'": "&#x27;",
							"`": "&#x60;",
							"=": "&#x3D;",
						})[sign]!,
				),
			"HTML, by names": (text: string) =>
				text
					.replaceAll("&", "&amp;")
					.replaceAll("=", "&equals;")
					.replaceAll("é", "&eacute;")
					.replaceAll("'", "&apos;")
					.replaceAll("<", "&lt;")
					.replaceAll("%", "&percnt;"),
			"HTML, every character": (text: string) => text.replace(/./g, (sign) => `&#${sign.charCodeAt(0)};`),
			JSON: (text: string) => JSON.stringify(text).slice(1, -1),
			"JSON, as Gson writes it": signs((code) => `\\u${hex(code, 4)}`),
			"JavaScript, by \\x": signs((code) => `\\x${hex(code, 2)}`),
		};
		for (const [writer, write] of Object.entries(writers))
			for (const each of [value, "Ab1=Cd2'"]) {
				const out = await hidden(`<b>${write(each)}</b>`, each);
				assert.equal(out, "<b>[hidden KEY]</b>", `${writer}: ${write(each)}`);
			}
		const text = "&#x110000; &#99999999; &nosuch; &amp; \\u00 \\x &#";
		assert.equal(await hidden(text), text);
	});

	it("holds up other work for a moment at most, whatever the output holds and with forty short values", async () => {
		const size = 256 * 1024;
		const texts = {
			words: "lorem ipsum dolor sit amet ".repeat(size / 27),
			"nearly a value": "q00w!z7".repeat(size / 7),
			accents: "éñü ".repeat(size / 4),
			"letters beyond": "\u{1d400}".repeat(size / 2),
			"HTML's signs": "&#233;".repeat(size / 6),
			"JSON's signs": "\\u00e9".repeat(size / 6),
			"an address": "a%c3%a9".repeat(size / 7),
			unseen: "a\u200b".repeat(size / 2),
			colours: "\u001b[1ma".repeat(size / 5),
			"titles never ended": "\u001b]".repeat(size / 2),
			"titles ended once": `${"\u001b]".repeat(size / 2)}\u0007`,
			"titles, one character each": "\u009d".repeat(size),
			"commands never ended": "\u001b[".repeat(size / 2),
			"one long command": `\u001b[${"1".repeat(size)}`,
			ampersands: "&".repeat(size),
			backslashes: "\\".repeat(size),
		};
		const forty = Array.from({ length: 40 }, (_, at) => ({
			name: `L${at}`,
			value: `${at % 2 === 0 ? "q" : "é"}${String(at).padStart(2, "0")}w!z7x`,
		}));
		for (const [what, text] of Object.entries(texts)) {
			// The best of three: other programs of this machine hold it up too.
			const runs = [];
			for (let run = 0; run < 3; run++) {
				let [longest, last] = [0, performance.now()];
				const beat = setInterval(() => {
					const now = performance.now();
					longest = Math.max(longest, now - last);
					last = now;
				}, 1);
				await hide(text, forty);
				await new Promise((later) => setTimeout(later, 5));
				clearInterval(beat);
				runs.push(longest);
			}
			assert.ok(Math.min(...runs) < 60, `${what}: ${Math.round(Math.min(...runs))} ms`);
		}
		assert.equal(
			await hidden(`\u001b]0;a title\u0007${TOKEN}\u001b]never ended ${TOKEN}`),
			"[hidden KEY]never ended [hidden KEY]",
		);
	});

	it("is told apart from others that share a piece with it, and is hidden wherever a long text is parted to be read", async () => {
		const keys = [
			{ name: "A", value: "shared-piece-1234-and-A-goes-on" },
			{ name: "B", value: "shared-piece-1234-then-B-does" },
			{ name: "C", value: "é1w!z7xq" },
		];
		const out = await hide(`${keys[0]!.value} ${keys[1]!.value} ${keys[2]!.value}`, keys);
		// The piece both have goes to the first of them, unless the other is under way.
		assert.equal(out, "[hidden A] [hidden A][hidden B] [hidden C]");
		// However the text is cut up to be read, also through a letter of two units.
		for (let at = 16_370; at < 16_390; at++) {
			const text = `${"x".repeat(at)}<${keys[2]!.value}>\u{10400}`;
			assert.equal(await hide(text, keys), `${"x".repeat(at)}<[hidden C]>\u{10400}`, String(at));
			const beyond = "\u{1d400}\u{10400}b1c2d3";
			assert.equal(
				await hide(`${"x".repeat(at)}${beyond}`, [{ name: "D", value: beyond }]),
				`${"x".repeat(at)}[hidden D]`,
				String(at),
			);
		}
	});

	it("is hidden with every accent HTML has a name for", async () => {
		const names = {
			...{ "&eacute;": "é", "&Egrave;": "È", "&ntilde;": "ñ", "&ccedil;": "ç", "&aring;": "å", "&ouml;": "ö" },
			...{ "&scaron;": "š", "&Zcaron;": "Ž", "&sacute;": "ś", "&aogon;": "ą", "&zdot;": "ż", "&abreve;": "ă" },
			...{ "&omacr;": "ō", "&odblac;": "ő", "&oslash;": "ø", "&Lstrok;": "Ł", "&szlig;": "ß", "&aelig;": "æ" },
		};
		for (const [name, letter] of Object.entries(names)) {
			const value = `ab1${letter}cd2${letter}ef`;
			assert.equal(await hidden(value.replaceAll(letter, name), value), "[hidden KEY]", name);
		}
	});

	it("is hidden in another case, its accented letters too", async () => {
		for (const value of ["mÁyBe6789", "contraseñaÑandú", "ΟΔΥΣΣΕΥΣ12", "µ-Ünïcode-1"])
			for (const text of [value.toLowerCase(), value.toUpperCase(), encodeURIComponent(value.toLowerCase())])
				assert.equal(await hidden(`<${text}>`, value), "<[hidden KEY]>", text);
		assert.equal(await hidden("<İstanbul-9>", "İstanbul-9"), "<[hidden KEY]>", "a letter whose length would change");
	});

	it("is hidden inside a longer text's base64, at every offset", async () => {
		for (const user of ["", "a", "ab", "abc", "user@example.com:"]) {
			const text = await hidden(`Authorization: Basic ${b64(`${user}${TOKEN}`)}`);
			assert.match(text, /\[hidden KEY\]/);
			for (const piece of [b64(TOKEN), b64(` ${TOKEN}`), b64(`  ${TOKEN}`)]) gone(text, piece.slice(4, -4));
		}
	});

	it("is hidden in a dump of its bytes", async () => {
		const bytes = Buffer.from(TOKEN);
		const rows = [0, 16].map((from) => {
			const row = bytes.subarray(from, from + 16);
			const pairs = row.toString("hex").match(/.{1,4}/g)!;
			return `${from.toString(16).padStart(8, "0")}: ${pairs.join(" ").padEnd(40)} ${row.toString("latin1")}`;
		});
		const text = await hidden(rows.join("\n"));
		gone(text, bytes.toString("hex"), 24);
		gone(text, TOKEN);
	});

	it("of several lines is hidden whole, by its lines and by a piece of one", async () => {
		const [, first, second, last] = KEY_FILE.split("\n") as [string, string, string, string];
		assert.equal(
			await hidden(KEY_FILE, KEY_FILE),
			"-----BEGIN PRIVATE KEY-----\n[hidden KEY]\n-----END PRIVATE KEY-----\n",
		);
		assert.equal(await hidden(`1: ${second}`, KEY_FILE), "1: [hidden KEY]");
		assert.equal(await hidden(`…${first.slice(20, 40)}…`, KEY_FILE), "…[hidden KEY]…");
		assert.equal(await hidden(last, KEY_FILE), "[hidden KEY]");
		const json = await hidden(JSON.stringify({ key: KEY_FILE }), KEY_FILE);
		for (const line of [first, second, last]) gone(json, line);
		gone(await hidden(b64(KEY_FILE).replace(/(.{76})/g, "$1\n"), KEY_FILE), b64(KEY_FILE).slice(0, -4));
	});

	it("leaves a key file's first and last line alone: they are in every key", async () => {
		const other = "-----BEGIN PRIVATE KEY-----\n(another)\n-----END PRIVATE KEY-----";
		assert.equal(await hidden(other, KEY_FILE), other);
	});

	it("shorter than 12 characters is hidden whole, also spaced and in another case", async () => {
		assert.equal(await hidden("pin 4711-abc, PIN 4711-ABC", "4711-abc"), "pin [hidden KEY], PIN [hidden KEY]");
		assert.equal(await hidden("4711- abc", "4711-abc"), "[hidden KEY]");
		assert.equal(await hidden("4711-ab 4711", "4711-abc"), "4711-ab 4711");
	});

	it("saved when shorter ones were still taken is hidden as it is", async () => {
		assert.equal(await hidden("pin 4711, late step", "4711"), "pin [hidden KEY], late step");
	});

	it("doesn't hold up the server while a long one is looked for", async () => {
		let turns = 0;
		const ticking = setInterval(() => turns++, 1);
		const value = Array.from({ length: 1800 }, (_, at) => (at * 7919 + 104729).toString(36).padStart(9, "x")).join(
			"/",
		);
		const text = `${"lorem ipsum ".repeat(20_000)}${value}`;
		assert.ok((await hidden(text, value)).endsWith("ipsum [hidden KEY]"));
		clearInterval(ticking);
		assert.ok(turns > 5, `${turns} turns`);
	});

	it("is hidden when it has invisible or control characters itself", async () => {
		for (const odd of ["\u200b", "\u00ad", "\u0007", "\u001b", "\u2066", "\ufe0f", "\u{e0041}"]) {
			const value = `demo_key1${odd}_secret99`;
			assert.equal(await hidden(`<${value}>`, value), "<[hidden KEY]>", JSON.stringify(odd));
			assert.equal(await hidden("<demo_key1_secret99>", value), "<[hidden KEY]>", JSON.stringify(odd));
		}
	});

	it("of the shortest length is hidden in base64 at every offset, in hexadecimal and wrapped", async () => {
		const value = "a7-Kp?2x".slice(0, VALUE_MIN);
		assert.equal(value.length, VALUE_MIN);
		for (const before of ["", "a", "a:", "abc:", "user:"])
			for (const after of ["", "\n", "ab", "abc"])
				assert.match(await hidden(`Basic ${b64(before + value + after)}`, value), /\[hidden KEY\]/, before + after);
		assert.equal(await hidden(Buffer.from(value).toString("hex"), value), "[hidden KEY]");
		assert.equal(await hidden([...value].join("\n"), value), "[hidden KEY]");
	});

	it("is hidden as HTML's &apos; and as Go's JSON writes < > and &", async () => {
		assert.equal(await hidden("ab&apos;cd&apos;ef&apos;gh", "ab'cd'ef'gh"), "[hidden KEY]");
		assert.equal(await hidden("ab\\u003ccd\\u003eef\\u0026gh", "ab<cd>ef&gh"), "[hidden KEY]");
	});

	it("is hidden in the other Unicode form of its letters", async () => {
		const value = "contraseña-pública-é1";
		const [composed, parted] = [value.normalize("NFC"), value.normalize("NFD")];
		assert.notEqual(composed, parted);
		for (const saved of [composed, parted])
			for (const printed of [composed, parted]) {
				assert.equal(await hidden(`<${printed}>`, saved), "<[hidden KEY]>");
				assert.match(await hidden(b64(printed), saved), /^\[hidden KEY\]=*$/);
			}
	});

	it("saved in a form that was long enough is hidden in the shorter one too", async () => {
		const saved = "cafe\u0301123";
		for (const printed of [saved, "caf\u00e9123"])
			assert.equal(await hidden(`<${printed}>`, saved), "<[hidden KEY]>", JSON.stringify(printed));
	});

	it("names the key it belongs to", async () => {
		const keys = [
			{ name: "FIRST", value: "first-demo-value-1" },
			{ name: "SECOND", value: "second-demo-value-2" },
		];
		assert.equal(await hide("first-demo-value-1 second-demo-value-2", keys), "[hidden FIRST] [hidden SECOND]");
	});

	it("is not recognised in the forms the threat model names", async () => {
		const unseen = [[...TOKEN].reverse().join(""), TOKEN.slice(0, 11), [...TOKEN].join("-"), b64(b64(TOKEN))];
		for (const text of unseen) assert.equal(await hidden(text), text);
	});
});
