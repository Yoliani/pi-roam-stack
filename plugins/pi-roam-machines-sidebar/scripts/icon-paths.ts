// Writes icon-paths.ts, the outlines of the icons Pi's public API doesn't offer, and icon-shapes.ts, those of every
// icon, for server code that hands them to another app (the page doesn't load that file). Both from Elanor's package of
// Material Symbols, which comes with Pi Roam as a development dependency. `node scripts/icon-paths.ts`, then
// `npm run format`.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const NAMES = (
	"shopping-cart storefront sell payments account-balance receipt-long package-2 local-shipping rocket-launch " +
	"bug-report database dns api extension widgets dashboard smartphone web deployed-code robot-2 science biotech " +
	"school lightbulb star favorite flag bookmark palette photo-camera movie music-note headphones mic newspaper mail " +
	"sports-esports casino trophy sports-soccer toys eco potted-plant pets forest sunny water-drop restaurant coffee " +
	"cake flight directions-car train map location-on apartment cottage factory handyman architecture fitness-center " +
	"medical-services gavel translate work diamond celebration"
).split(" ");

/** No choice for a project: this plugin's own use. */
const APART = ["snooze"];

const here = join(import.meta.dirname, "..");
const from = join(here, "node_modules/@earendil-works/elanor-icons-react/dist");
const outlines = (names: readonly string[]) =>
	Promise.all(
		names.map(async (name) => {
			const path = /createIcon\("[^"]+", "0 -960 960 960", "([^"]+)"\)/.exec(
				await readFile(join(from, `${name}.js`), "utf8"),
			)?.[1];
			if (path === undefined) throw new Error(`no outline of ${name}`);
			return `\t"${name}": "${path}",`;
		}),
	);
const [paths, apart] = [await outlines(NAMES), await outlines(APART)];
const { revision } = JSON.parse(await readFile(join(from, "provenance.json"), "utf8")) as { revision: string };
await writeFile(
	join(here, "icon-paths.ts"),
	`// Google's Material Symbols Outlined, unchanged: Copyright Google LLC, Apache License 2.0 (licenses/material-symbols.txt).
// From https://github.com/google/material-design-icons at ${revision}, weight 400, size 20, packaged by Elanor.
// Made by scripts/icon-paths.ts: change the names there.

export const ICON_PATHS = {
${paths.join("\n")}
} as const;

export const OTHER_PATHS = {
${apart.join("\n")}
} as const;
`,
);
const [notice, license] = await Promise.all(["NOTICE", "LICENSE"].map((name) => readFile(join(from, name), "utf8")));
await writeFile(join(here, "licenses/material-symbols.txt"), `${notice}\n${license}`);

// Every icon a project can have, by the names of `icons.tsx`, Pi's own too. A few of Pi's are Elanor's own drawings, in
// another view box.
const icons = await readFile(join(here, "icons.tsx"), "utf8");
const table = icons.slice(icons.indexOf("const ALL = {"), icons.indexOf("} as const satisfies"));
const shapes = await Promise.all(
	[...table.matchAll(/^\t"?([a-z0-9-]+)"?:/gm)].map(async ([, name]) => {
		const [, box, path] =
			/createIcon\("[^"]+", "([^"]+)", "([^"]+)"\)/.exec(await readFile(join(from, `${name}.js`), "utf8")) ?? [];
		if (path === undefined) throw new Error(`no outline of ${name}`);
		return `\t"${name}": ["${box}", "${path}"],`;
	}),
);
await writeFile(
	join(here, "icon-shapes.ts"),
	`// Google's Material Symbols Outlined, some as Elanor redrew them (licenses/material-symbols.txt): every icon a project
// can have, by name, as its view box and an SVG path. For server code alone (\`project-looks.ts\`).
// Made by scripts/icon-paths.ts.

export const ICON_SHAPES: { readonly [name: string]: readonly [box: string, path: string] | undefined } = {
${shapes.join("\n")}
};
`,
);
