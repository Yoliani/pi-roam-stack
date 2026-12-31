// Pictures of the previews on a throwaway Pi with a scripted model, on a desktop and a phone:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]...`. `--beside` loads one more plugin,
// to see them together. Your own Pi is never touched. It fails if a page or the server reports an error.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";
import { CODE, DRAWING, NOTES, PAGE, pdf, TABLE } from "./samples.ts";
import { MP4 } from "./videos.ts";

const args = process.argv.slice(2);
const folder = resolve(args.find((arg) => !arg.startsWith("--")) ?? "/tmp/pi-roam-file-previews");
const beside = args.filter((arg) => arg.startsWith("--beside=")).map((arg) => resolve(arg.slice("--beside=".length)));
await mkdir(folder, { recursive: true });
const wrong: string[] = [];

/** In the page: gives the message box the files named, made there. */
const attach = (names: readonly string[]) => `(async () => {
	const texts = ${JSON.stringify({ "notes.md": NOTES, "orders.csv": TABLE, "export.ts": CODE, "report.html": PAGE, "logo.svg": DRAWING, "contract.pdf": pdf(12) })};
	const video = Uint8Array.from(atob("${MP4}"), (each) => each.charCodeAt(0));
	const types = { mp4: "video/mp4", md: "text/markdown", csv: "text/csv", svg: "image/svg+xml", pdf: "application/pdf", png: "image/png" };
	const picture = async (name) => {
		const [width, height] = name.startsWith("tall") ? [700, 1500] : [1600, 1000];
		const canvas = Object.assign(document.createElement("canvas"), { width, height });
		const draw = canvas.getContext("2d");
		const sky = draw.createLinearGradient(0, 0, 0, height);
		sky.addColorStop(0, name.startsWith("tall") ? "#3a2d6b" : "#7db8e8");
		sky.addColorStop(1, name.startsWith("tall") ? "#e58c6a" : "#f6e3c4");
		draw.fillStyle = sky;
		draw.fillRect(0, 0, width, height);
		draw.fillStyle = "#fff6d8";
		draw.beginPath();
		draw.arc(width * 0.7, height * 0.3, width * 0.08, 0, 7);
		draw.fill();
		for (const [at, color] of ["#5d8a66", "#3f6b52", "#274a3b"].entries()) {
			draw.fillStyle = color;
			draw.beginPath();
			draw.moveTo(0, height);
			for (let x = 0; x <= width; x += 20)
				draw.lineTo(x, height * (0.6 + at * 0.12) + Math.sin(x / (170 - at * 30) + at) * height * 0.07);
			draw.lineTo(width, height);
			draw.fill();
		}
		return new Promise((done) => canvas.toBlob(done, "image/png"));
	};
	const transfer = new DataTransfer();
	for (const name of ${JSON.stringify(names)}) {
		const type = types[name.split(".").at(-1)] ?? "";
		transfer.items.add(new File([name.endsWith(".mp4") ? video : texts[name] ?? (name.endsWith(".png") ? await picture(name) : "PK\\0\\0")], name, { type }));
	}
	const input = document.querySelector('[data-composer-field] input[type="file"]');
	input.files = transfer.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
})()`;

/** Who the pictures are of: with a role in all of Pi, as a new session is made there. */
const sam = async (server: TestServer, ctx: Context) => {
	const pi = await server.host.root(async (inside) => (await inside.get(Things, {})).pi({}, inside), ctx);
	return person(server, { name: "Sam", in: [pi], role: "admin" }, ctx);
};

const FIELD = "[data-composer-field] [contenteditable]";

for (const [size, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	const temporary = await realpath(await mkdtemp(join(tmpdir(), "previews-shots-")));
	const plugins = [
		TEST_MODEL_PROVIDER,
		...(await Promise.all(
			[resolve(import.meta.dirname, ".."), ...beside].map((each) => pluginCopy(each, temporary)),
		)),
	];
	const page = await openPage(
		{
			viewport,
			plugins,
			colorScheme: "light",
			allowWarnings: "pictures only",
			as: sam,
			idleMs: 60_000,
		},
		context,
	);
	const { browser, server } = page;
	let step = 0;
	const shot = async (name: string) => {
		step++;
		for (const scheme of ["light", "dark"] as const) {
			await browser.colorScheme(scheme);
			await new Promise((done) => setTimeout(done, 700));
			await browser.screenshot(join(folder, `${size}-${step}-${name}-${scheme}.png`));
		}
		await browser.colorScheme("light");
	};
	const loaded = (list: string, count: number) =>
		browser.wait(`(() => {
			const cards = [...document.querySelectorAll('[data-file-previews="${list}"]:last-of-type [data-file-preview]')];
			return cards.length >= ${count} && document.querySelectorAll('[data-composer] [data-upload="uploading"]').length === 0;
		})()`);
	const send = async (answers: number) => {
		await browser.wait(`document.querySelectorAll('[data-composer] [data-upload]').length === 0`);
		await browser.click("[data-composer-send]");
		await browser.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === ${answers}`);
		await browser.wait(`document.querySelectorAll('[data-file-previews="message"]').length === ${answers}`);
	};
	try {
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [
			"The hills sit well behind the title. I would crop the sky a little.",
			"All read. The export matches the notes.",
			"It moves well.",
		];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const session = await server.host.root(async (ctx) => {
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
			const by = { kind: "person", person: page.as.person } as const;
			const made = { workspace: pi, name: "Order export", input, by };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
		}, context);
		await page.open(`/at/w/${session}?app=${CodingApp}`);
		await browser.wait(`document.querySelector('[data-composer-field] input[type="file"]') !== null`);
		await browser.type(FIELD, "How does this look as the cover?");
		await browser.evaluate(attach(["cover.png"]));
		await loaded("box", 1);
		await shot("box-picture");
		await send(1);
		await shot("sent-picture");
		await browser.type(FIELD, "Check these against each other");
		await browser.evaluate(
			attach([
				"notes.md",
				"cover.png",
				"clip.mp4",
				"tall.png",
				"contract.pdf",
				"orders.csv",
				"export.ts",
				"report.html",
				"logo.svg",
				"backup.zip",
			]),
		);
		await loaded("box", 10);
		await shot("box-many");
		if (size === "phone") {
			// As the keyboard leaves it.
			await browser.click(FIELD);
			await browser.size({ ...viewport, height: 480 });
			await browser.wait(`document.querySelector("[data-composer][data-keyboard-up]") !== null`);
			await shot("box-keyboard");
			await browser.size(viewport);
		}
		await send(2);
		await shot("sent-many");
		await browser.type(FIELD, "And this is how it moves");
		await browser.evaluate(attach(["clip.mp4"]));
		await browser.wait(`document.querySelector('[data-file-previews="box"] [data-file-preview-video]') !== null`);
		await shot("box-video");
		await send(3);
		await browser.wait(`document.querySelector("[data-lone] [data-file-preview-video]") !== null`);
		await shot("sent-video");
		await browser.click('[data-file-previews="message"] [data-look="picture"] button');
		await browser.wait(`document.querySelector("[data-files-viewer]") !== null`);
		await shot("open");
		await browser.escape();
		await browser.wait(`document.querySelector("[data-files-viewer]") === null`);
		await browser.call("Network.enable");
		await browser.call("Network.setBlockedURLs", { urls: ["*/upload/*"] });
		await browser.evaluate(attach(["notes.md"]));
		await browser.wait(`document.querySelector('[data-file-preview="failed"]') !== null`);
		await shot("box-failed");
		await browser.call("Network.setBlockedURLs", { urls: [] });
		await browser.click("[data-file-preview-remove]");
		await browser.wait(`document.querySelector('[data-file-previews="box"]') === null`);
		await page.open(`/at/w/${pi}?app=${CodingApp}`);
		await browser.wait(`document.querySelector('[data-composer-field] input[type="file"]') !== null`);
		await browser.evaluate(attach(["cover.png", "notes.md"]));
		await loaded("box", 2);
		await shot("new-session");
		const others = browser.errors.filter((error) => !error.includes("ERR_BLOCKED_BY_CLIENT"));
		for (const error of [...others, ...server.errors, ...server.pageErrors]) wrong.push(`${size}: ${String(error)}`);
	} finally {
		await page.close(context);
		await rm(temporary, { recursive: true, force: true });
	}
}
assert.deepEqual(wrong, []);
process.exit(0);
