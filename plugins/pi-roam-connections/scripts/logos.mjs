// Copies the logos Connections shows from theSVG into the plugin. Run by hand: `node scripts/logos.mjs`, then look at
// what it prints and at `git diff`. To take a newer version, change the version and its `integrity` below.
//
// A logo is chosen by a service's own domain in theSVG's data, never by a name alone. Which services there are comes
// from integrations.sh. What is downloaded is only read as text, never run.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const THE_SVG = {
	name: "@thesvg/icons",
	version: "4.1.10",
	url: "https://registry.npmjs.org/@thesvg/icons/-/icons-4.1.10.tgz",
	integrity: "sha512-iOEK2d8lG4tEA3LsK88NCwfPCvaGwCJ9Ca+Z7t+iijZ/ZzWFi9I5z0UqBsxU590wad/fOFmFon06vW/7Ep/07A==",
};
/** For what theSVG has under no free license. */
const GILBARBARA = {
	name: "@iconify-json/logos",
	version: "1.2.21",
	url: "https://registry.npmjs.org/@iconify-json/logos/-/logos-1.2.21.tgz",
	integrity: "sha512-iGTg0qaVfEvrmz7Cml9zDlv8S5wSOjn9Jg4MoTml9o/GKpMDbeF/tgtbPfR7/0UhzMnBfmmiKeyG6hlR3KpaaA==",
};
const FREE = new Set(["CC0-1.0", "MIT"]);
/** Domains a service has beside the one in theSVG's data. */
const ALSO = { "notion.com": "notion", "githubcopilot.com": "github", "x.com": "x", "linkedin.com": "linkedin" };
const FROM_GILBARBARA = { "monday.com": "monday-icon" };

const WEB = join(import.meta.dirname, "../plugins/connections/web");
const TO = join(WEB, "logos");

async function text(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url}: ${response.status}`);
	return response.text();
}
async function unpacked({ integrity, name, url }) {
	const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
	const is = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
	if (is !== integrity) throw new Error(`${name} isn't the version this script knows: ${is}`);
	const folder = mkdtempSync(join(tmpdir(), "logos-"));
	writeFileSync(join(folder, "package.tgz"), bytes);
	execFileSync("tar", ["xzf", "package.tgz"], { cwd: folder });
	return folder;
}

// Domains.

const rules = new Set(
	(await text("https://publicsuffix.org/list/public_suffix_list.dat"))
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith("//")),
);
/** What was registered: `linear.app` of `mcp.linear.app`; `""` for a suffix anyone gets names under. */
function registered(host) {
	const parts = host.split(".");
	for (let at = 0; at < parts.length; at++) {
		const rest = parts.slice(at).join(".");
		const wild = `*.${parts.slice(at + 1).join(".")}`;
		if (!rules.has(`!${rest}`) && (rules.has(rest) || rules.has(wild)))
			return at ? parts.slice(at - 1).join(".") : "";
	}
	return parts.slice(-2).join(".");
}
/** Others get names under it: `up.railway.app`. */
const shared = (domain) => [...rules].some((rule) => rule.endsWith(`.${domain}`));
const plain = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const label = (domain) => plain(domain.split(".")[0]);
const hostOf = (url) => URL.parse(url ?? "")?.hostname.replace(/^www\./, "") ?? "";

// theSVG.

const theSvg = await unpacked(THE_SVG);
const dist = join(theSvg, "package/dist");
const icons = [];
for (const file of readdirSync(dist)) {
	if (!file.endsWith(".js") || /^(index|_)/.test(file)) continue;
	const code = readFileSync(join(dist, file), "utf8");
	const word = (name) => code.match(new RegExp(`^export const ${name} = (".*");$`, "m"))?.[1];
	const list = code.match(/^export const aliases = (\[.*\]);$/m)?.[1] ?? "[]";
	const variants = Object.fromEntries(
		[...code.matchAll(/^ {2}"(\w+)": `([^`]*)`,?$/gm)].map(([, k, svg]) => [k, svg]),
	);
	if (!word("slug") || !variants.default) continue;
	const [slug, title, hex, license, url] = ["slug", "title", "hex", "license", "url"].map((name) =>
		JSON.parse(word(name) ?? '""'),
	);
	icons.push({ slug, hex, license, url, variants, names: [slug, title, ...JSON.parse(list)].map(plain) });
}
const byDomain = Map.groupBy(icons, ({ url }) => registered(hostOf(url)));
/** The one logo of a domain: called like it, or the only one that names the domain's front page. */
function iconOf(domain) {
	const all = byDomain.get(domain) ?? [];
	const called = all.filter(({ names }) => names.includes(label(domain)));
	const front = all.filter(({ url }) => hostOf(url) === domain && URL.parse(url).pathname === "/");
	return (
		called.find(({ slug }) => plain(slug) === label(domain)) ??
		(called.length === 1 ? called[0] : front.length === 1 ? front[0] : undefined)
	);
}

// What a picture may hold.

const ELEMENTS = new Set(
	"svg g path circle ellipse rect polygon polyline line defs linearGradient radialGradient stop clipPath mask use title desc".split(
		" ",
	),
);
function unsafe(svg) {
	if (/<[!?]|&(?!(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.test(svg)) return "markup";
	for (const [, name] of svg.matchAll(/<\/?([^\s/>]+)/g)) if (!ELEMENTS.has(name)) return `<${name}>`;
	if (/[\s"']on\w+\s*=/i.test(svg)) return "an event handler";
	for (const [, to] of svg.matchAll(/href\s*=\s*["']([^"']*)/gi)) if (!to.startsWith("#")) return "a link";
	for (const [, to] of svg.matchAll(/url\(\s*["']?([^)]*)/gi)) if (!to.startsWith("#")) return "a url()";
	if (/javascript:|data:|@import|expression\(/i.test(svg)) return "a script or data";
	return "";
}

// How it looks.

function shape(svg) {
	const [, , width, height] = (svg.match(/viewBox="([^"]+)"/)?.[1] ?? "")
		.trim()
		.split(/[\s,]+/)
		.map(Number);
	return width / height;
}
const isTile = (svg) => svg && shape(svg) > 0.6 && shape(svg) < 1.7;

const NAMED = { black: "000000", white: "ffffff" };
/** Every color in it as hex, black where a shape names none; `?` for one written otherwise. */
function colors(whole) {
	const svg = whole.replace(/<(clipPath|mask)[\s\S]*?<\/\1>/g, "");
	const found = [...svg.matchAll(/(?:fill|stroke|stop-color)\s*[=:]\s*["']?\s*([^"';>]+)/g)].map(([, color]) =>
		color.trim().toLowerCase(),
	);
	const root = svg.match(/<svg[^>]*>/)?.[0] ?? "";
	const bare = /<(path|circle|ellipse|rect|polygon)(?![^>]*(fill|stroke|class)\s*[=:])[^>]*>/.test(svg);
	if (!/fill\s*[=:]/.test(root) && !/<g[^>]*fill/.test(svg) && bare) found.push("black");
	const hex = found
		.filter((color) => !/^(none|transparent|url|nonzero|evenodd)/.test(color))
		.map((color) => NAMED[color] ?? (color === "currentcolor" ? NAMED.black : color.replace(/^#/, "")))
		.map((color) => (/^[\da-f]{3,4}$/.test(color) ? [...color].map((one) => one + one).join("") : color))
		.map((color) => (/^[\da-f]{6}([\da-f]{2})?$/.test(color) ? color.slice(0, 6) : "?"));
	return [...new Set(hex)];
}
function light(hex) {
	const [r, g, b] = [0, 2, 4]
		.map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
		.map((one) => (one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Only its outline counts where it is one dark color: drawn dark on light, white on dark. */
const isDark = (hex) => hex !== "?" && light(hex) < 0.08;
const isWhite = (hex) => hex !== "?" && light(hex) > 0.8;

const onlyRoot = (svg, change) => svg.replace(/<svg[^>]*>/, change);
/** Without a size of its own: the page gives it one. */
const sizeless = (svg) =>
	onlyRoot(svg, (root) => root.replace(/\s(width|height|class|style)="[^"]*"/g, "")).replace(
		/<title>[^<]*<\/title>/,
		"",
	);
const inColor = (svg, hex) =>
	onlyRoot(svg.replace(/currentColor/gi, `#${hex}`), (root) =>
		/\sfill=/.test(root) ? root : root.replace("<svg", `<svg fill="#${hex}"`),
	);

function drawn({ hex, variants }) {
	const { color, dark, default: usual, icon, light: onLight, mono, square } = variants;
	for (const svg of [usual, color, icon, square, onLight, dark]) {
		if (!isTile(svg)) continue;
		const all = colors(svg);
		if (all.every(isWhite)) continue;
		const outline = all.every(isDark);
		return { svg, kind: outline ? "outline" : all.some(isDark) ? "mixed" : "picture" };
	}
	if (!isTile(mono)) return;
	return {
		svg: inColor(mono, hex || "000000"),
		kind: isDark((hex || "000000").toLowerCase()) ? "outline" : "picture",
	};
}

// Which services.

const servers = JSON.parse(await text("https://integrations.sh/api.json")).data.filter(
	({ connectUrl, kind }) => kind === "mcp" && URL.canParse(connectUrl ?? ""),
);
const wanted = new Map(
	Object.entries(ALSO).map(([domain, slug]) => [domain, icons.find((icon) => icon.slug === slug)]),
);
const others = new Set();
const twins = [];
for (const { connectUrl, domain } of servers) {
	const own = registered(domain);
	const at = registered(hostOf(connectUrl));
	if (!own || !at) continue;
	// A server somewhere else than at its service: that place serves others, unless it is called the same.
	if (own !== at && label(own) !== label(at)) {
		others.add(at);
		continue;
	}
	const icon = iconOf(own) ?? iconOf(at);
	if (!icon) continue;
	if (own !== at && !wanted.has(at)) twins.push(`${at} (as ${own})`);
	for (const one of [own, at]) if (!wanted.has(one)) wanted.set(one, icon);
}

const kept = new Map();
const left = { "not free": [], "serves others too": [], "too wide or white": [], unsafe: [] };
for (const [domain, icon] of [...wanted].sort(([a], [b]) => (a < b ? -1 : 1))) {
	if (FROM_GILBARBARA[domain]) continue;
	const { license, slug, url } = icon;
	if (!ALSO[domain] && (others.has(domain) || shared(domain))) left["serves others too"].push(domain);
	else if (!FREE.has(license)) left["not free"].push(`${domain} (${license.slice(0, 40)})`);
	else {
		const picture = drawn(icon);
		const why = picture && unsafe(sizeless(picture.svg));
		if (!picture) left["too wide or white"].push(domain);
		else if (why) left.unsafe.push(`${domain}: ${why}`);
		else kept.set(domain, { ...picture, file: slug, license, url, from: THE_SVG.name });
	}
}
const gilbarbara = await unpacked(GILBARBARA);
const { icons: more } = JSON.parse(readFileSync(join(gilbarbara, "package/icons.json"), "utf8"));
for (const [domain, slug] of Object.entries(FROM_GILBARBARA)) {
	const { body, height = 256, width = 256 } = more[slug];
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`;
	if (unsafe(svg)) throw new Error(`${slug}: ${unsafe(svg)}`);
	kept.set(domain, {
		svg,
		kind: "picture",
		file: slug,
		license: "CC0-1.0",
		url: `https://${domain}`,
		from: GILBARBARA.name,
	});
}
for (const folder of [theSvg, gilbarbara]) rmSync(folder, { recursive: true });

// Into the plugin.

const before = (() => {
	try {
		return new Map(readdirSync(TO).map((file) => [file, readFileSync(join(TO, file), "utf8")]));
	} catch {
		return new Map();
	}
})();
rmSync(TO, { recursive: true, force: true });
mkdirSync(TO, { recursive: true });
const domains = [...kept.keys()].sort();
const files = new Map([...kept.values()].map((one) => [one.file, one]));
const names = [...files.keys()].sort();
for (const name of names) writeFileSync(join(TO, `${name}.svg`), `${sizeless(files.get(name).svg).trim()}\n`);
const variable = (name) => `_${name.replace(/\W/g, "_")}`;
writeFileSync(
	join(WEB, "logo-files.ts"),
	`// Written by scripts/logos.mjs: don't edit. Where each logo is from: ./logos/SOURCES.md.
${names.map((name) => `import ${variable(name)} from "./logos/${name}.svg?url";`).join("\n")}

/** \`outline\`: one dark color, to be drawn white on dark. \`mixed\`: some of it is dark, and needs a light ground. */
export type LogoKind = "picture" | "outline" | "mixed";
/** By the domain a service's server is at. */
export const LOGO_FILES: Readonly<Record<string, readonly [url: string, kind: LogoKind]>> = {
${domains.map((domain) => `\t"${domain}": [${variable(kept.get(domain).file)}, "${kept.get(domain).kind}"],`).join("\n")}
};
`,
);
writeFileSync(
	join(TO, "SOURCES.md"),
	`# Where the logos are from

Written by \`scripts/logos.mjs\`. The logos and names belong to their owners and only show which service is meant; the
license is the one the collection states for the drawing.

- ${THE_SVG.name} ${THE_SVG.version}: https://github.com/glincker/thesvg (MIT)
- ${GILBARBARA.name} ${GILBARBARA.version}: https://github.com/gilbarbara/logos (CC0-1.0)

| Domain | File | License | Collection | Source it names |
| --- | --- | --- | --- | --- |
${domains
	.map((domain) => [domain, ...["file", "license", "from", "url"].map((key) => kept.get(domain)[key])])
	.map((row) => `| ${row.join(" | ")} |`)
	.join("\n")}
`,
);

const now = new Map(readdirSync(TO).map((file) => [file, readFileSync(join(TO, file), "utf8")]));
const print = (what, list) => console.log(`${what}: ${list.length}${list.length ? `\n  ${list.join(", ")}` : ""}`);
print(
	"New",
	[...now.keys()].filter((file) => !before.has(file)),
);
print(
	"Changed",
	[...now.keys()].filter((file) => before.has(file) && before.get(file) !== now.get(file)),
);
print(
	"Gone",
	[...before.keys()].filter((file) => !now.has(file)),
);
print("Same name at another ending", twins);
for (const [why, list] of Object.entries(left)) print(`Left out, ${why}`, list);
print(
	"Mixed",
	domains.filter((domain) => kept.get(domain).kind === "mixed"),
);
console.log(`${domains.length} domains, ${names.length} logos`);
