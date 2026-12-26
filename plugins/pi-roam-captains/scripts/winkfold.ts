// Writes `winkfold-art.ts`, the still avatars of the Winkfold library (MIT), from a checkout of its repository:
// `node scripts/winkfold.ts <folder of github.com/AdityaKodez/winkfold>`. Only what draws is kept: an avatar's name is in
// the list, and an image needs no title, role or hook inside it. It stops at anything but plain shapes.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const from = process.argv[2];
if (from === undefined) throw new Error("say where the checkout of Winkfold is");
const art = join(from, "packages/avatars");

/** The packs, in the order the picker offers them. */
const PACKS = ["doodles", "blocks", "profiles", "bloom", "stamps", "pixels", "blots", "bauhaus"];

/** The elements and attributes that may stand in an avatar: shapes, their paint and filters, and references within the same image. */
const ELEMENTS =
	/^(svg|g|defs|path|rect|circle|ellipse|line|polyline|polygon|use|clipPath|mask|linearGradient|radialGradient|stop|filter|fe[A-Z][A-Za-z]+)$/;
const HOOKS = / (?:data-[a-z-]+|role|aria-[a-z]+|class|version)="[^"]*"/g;

function small(svg: string, where: string): string {
	const kept = svg
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<title[^>]*>[\s\S]*?<\/title>/g, "")
		.replace(HOOKS, "")
		.replace(/\s+/g, " ")
		.replace(/> </g, "><")
		.replace(/ ?\/>/g, "/>")
		.trim();
	for (const [, element] of kept.matchAll(/<([a-zA-Z]+)/g))
		if (!ELEMENTS.test(element!)) throw new Error(`${where}: <${element}> is no plain shape`);
	for (const [, name, value] of kept.matchAll(/ ([a-zA-Z:-]+)="([^"]*)"/g)) {
		if (/^on/i.test(name!)) throw new Error(`${where}: ${name} is a script`);
		if (/href$/.test(name!) && !value!.startsWith("#")) throw new Error(`${where}: ${name} leads out of the image`);
		if (/url\((?!#)/.test(value!)) throw new Error(`${where}: ${name} leads out of the image`);
	}
	return kept;
}

type Listed = { readonly pack: string; readonly slug: string; readonly name: string };
const catalog = JSON.parse(readFileSync(join(art, "catalog.json"), "utf8")) as Listed[];
const missing = catalog.filter(({ pack }) => !PACKS.includes(pack));
if (missing.length > 0) throw new Error(`packs not listed here: ${[...new Set(missing.map(({ pack }) => pack))]}`);
const commit = execFileSync("git", ["-C", from, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const { version } = JSON.parse(readFileSync(join(art, "package.json"), "utf8")) as { version: string };
const license = readFileSync(join(from, "LICENSE"), "utf8").trim();

const rows = PACKS.map((pack) => {
	const faces = catalog
		.filter((each) => each.pack === pack)
		.map(({ slug, name }) => {
			if (!/^[a-z0-9-]{1,40}$/.test(slug)) throw new Error(`${pack}/${slug}: no id a captain can store`);
			const file = join(art, "assets", pack, "still", `${slug}.svg`);
			return `[${JSON.stringify(slug)}, ${JSON.stringify(name)}, ${JSON.stringify(small(readFileSync(file, "utf8"), file))}],`;
		});
	return `${pack}: [\n${faces.join("\n")}\n],`;
});

writeFileSync(
	new URL("../winkfold-art.ts", import.meta.url),
	`// The still avatars of Winkfold ${version} (https://winkfold.dev), written by \`scripts/winkfold.ts\` from
// https://github.com/AdityaKodez/winkfold at ${commit}. Don't edit.
//
${license.replace(/^/gm, "// ").replace(/ +$/gm, "")}

/** Each pack's avatars: the id Winkfold keeps for good, its name and its image. */
export const WINKFOLD_ART = {
${rows.join("\n")}
} as const satisfies Record<string, readonly (readonly [slug: string, name: string, svg: string])[]>;
`,
);
