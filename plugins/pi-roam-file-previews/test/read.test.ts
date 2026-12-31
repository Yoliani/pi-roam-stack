// What is read of a file and what is made of it, without a page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { deflateSync } from "node:zlib";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { LIMITS, linesOf, lookOf } from "../kinds.ts";
import { type Attached, linked, NO_LINKS } from "../own.ts";
import { pagesOf } from "../pdf.ts";
import { drawn } from "../pictures.ts";
import { inTurn, ownSource, read, type Source } from "../read.ts";
import { fileOf, isAttached, isPreviewed, nameOf } from "../subject.ts";
import { lengthOf } from "../videos.ts";
import { CODE, pdf } from "./samples.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const latin = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));

it("knows from a name what a card will be", () => {
	for (const name of ["a.png", "A.JPG", "drawing.svg"]) assert.equal(lookOf(name), "picture", name);
	for (const name of ["a.pdf", "a.zip", "a.docx", "song.mp3"]) assert.equal(lookOf(name), "plain", name);
	for (const name of ["a.mp4", "a.m4v", "A.MOV", "a.webm"]) assert.equal(lookOf(name), "video", name);
	for (const name of ["a.ts", "a.html", "Makefile", ".env", "a.csv", "what.xyz"])
		assert.equal(lookOf(name), "text", name);
	assert.equal(nameOf("~/notes/plan.md"), "plan.md");
	assert.equal(nameOf("C:\\work\\plan.md"), "plan.md");
});

it("takes a text's first lines, and nothing of what is no text", () => {
	assert.deepEqual(linesOf(bytes("one\r\ntwo\n\tthree\n\n"), true), ["one", "two", "  three"]);
	assert.equal(linesOf(bytes("x\n".repeat(500)), true)?.length, 12);
	assert.equal(linesOf(bytes("y".repeat(5_000)), true)?.[0]?.length, 160);
	assert.deepEqual(linesOf(bytes(""), true), []);
	assert.equal(linesOf(new Uint8Array([80, 75, 3, 4, 0, 0]), true), undefined);
	assert.equal(linesOf(new Uint8Array([0xff, 0xfe, 0x41]), true), undefined);
	const cut = bytes("año ñ").subarray(0, -1);
	assert.deepEqual(linesOf(cut, false), ["año "], "cut inside a letter");
	assert.equal(linesOf(cut, true), undefined);
});

it("counts a PDF's pages, also of a compressed one, and says nothing where it can't", async () => {
	assert.equal(await pagesOf(latin(pdf(12))), 12);
	assert.equal(await pagesOf(latin(pdf(1))), 1);
	const packed = deflateSync(
		Buffer.from("2 0 3 60 << /Type /Pages /Kids [3 0 R] /Count 7 >> << /Type /Page /Parent 2 0 R >>"),
	);
	const around = (about: string, end: string) =>
		new Uint8Array(
			Buffer.concat([
				Buffer.from(`%PDF-1.7\n9 0 obj\n<<${about}/Type /ObjStm /N 2 /First 8 /Filter /FlateDecode>>\nstream\r\n`),
				packed,
				Buffer.from(`${end}endstream\nendobj\n`),
			]),
		);
	assert.equal(await pagesOf(around(`/Length ${packed.length}`, "\r\n")), 7);
	assert.equal(await pagesOf(around("/Length 12 0 R", "\n")), 7, "its length elsewhere");
	assert.equal(await pagesOf(latin(`${pdf(3)}<< /Encrypt 5 0 R >>`)), undefined);
	assert.equal(await pagesOf(latin("not a PDF")), undefined);
	assert.equal(await pagesOf(latin("%PDF-1.7\n/ObjStm stream\nbroken endstream")), undefined);
});

it("takes no time for a PDF made to take it", async () => {
	const began = performance.now();
	await pagesOf(latin(`%PDF-1.7\n${"/Type /Pages << ".repeat(100_000)}`));
	await pagesOf(latin(`%PDF-1.7\n${"/ObjStm ".repeat(200_000)}`));
	assert.ok(performance.now() - began < 5_000);
});

it("draws a picture small, never larger than it is, and only the top of a very long one", () => {
	assert.deepEqual(drawn(4000, 3000, "large"), { shown: 3000, width: 853, height: 640 });
	assert.deepEqual(drawn(16, 16, "large"), { shown: 16, width: 16, height: 16 });
	assert.deepEqual(drawn(1000, 20_000, "large"), { shown: 2000, width: 320, height: 640 });
	assert.deepEqual(drawn(4000, 3000, "small"), { shown: 3000, width: 256, height: 192 });
});

function counted(size: number, content = "", isFile = true): Source & { readonly asked: (number | undefined)[] } {
	const asked: (number | undefined)[] = [];
	return {
		asked,
		about: async () => ({ key: "k", size, isFile }),
		address: () => Promise.reject(new Error("no video is read here")),
		bytes: async (_ctx, most) => {
			asked.push(most);
			return new Blob([content.slice(0, most)]);
		},
	};
}

it("reads only the start of a text, and nothing of a file over its limit", async () => {
	const text = counted(50_000_000, CODE);
	const shown = await read(text, "export.ts", "large", context);
	assert.ok(shown.shown.kind === "text" && shown.shown.lines[0]!.startsWith("export async function"));
	assert.deepEqual(text.asked, [LIMITS.text]);
	const picture = counted(LIMITS.picture + 1);
	assert.deepEqual((await read(picture, "huge.png", "large", context)).shown, {
		kind: "plain",
		size: LIMITS.picture + 1,
		why: "tooLarge",
	});
	assert.deepEqual(picture.asked, []);
	const film = await read(counted(LIMITS.video + 1), "huge.mp4", "large", context);
	assert.deepEqual(film.shown, { kind: "plain", size: LIMITS.video + 1, why: "tooLarge" });
	const long = counted(LIMITS.pdf + 1);
	assert.deepEqual((await read(long, "huge.pdf", "large", context)).shown, { kind: "plain", size: LIMITS.pdf + 1 });
	assert.deepEqual(long.asked, []);
	const zip = counted(10);
	await read(zip, "a.zip", "large", context);
	assert.deepEqual(zip.asked, []);
	assert.deepEqual((await read(counted(0, "", false), "src", "large", context)).shown, {
		kind: "plain",
		size: 0,
		why: "noFile",
	});
	const own = await read(ownSource(new File([pdf(3)], "a.pdf")), "a.pdf", "small", context);
	assert.ok(own.shown.kind === "plain" && own.shown.pages === 3);
});

it("reads two files at once at most, and skips one no longer wanted", async () => {
	let now = 0;
	let most = 0;
	const ends: (() => void)[] = [];
	const work = () => {
		most = Math.max(most, ++now);
		return new Promise<void>((end) =>
			ends.push(() => {
				now--;
				end();
			}),
		);
	};
	const left = new AbortController();
	const all = [
		inTurn(context, work),
		inTurn(context, work),
		inTurn(withAbortSignal(left.signal, context), work),
		inTurn(context, work),
	];
	const skipped = assert.rejects(all[2]!);
	left.abort();
	assert.equal(ends.length, 2);
	ends.shift()!();
	await skipped;
	while (ends.length < 2) await new Promise((done) => setImmediate(done));
	for (const end of ends) end();
	await Promise.all([all[0], all[1], all[3]]);
	assert.equal(most, 2);
	await inTurn(context, async () => {});
});

it("tells files' mentions from others and from folders", () => {
	const subject = { machine: "m1", path: "/work/a.md" };
	const type = "pi.files.file";
	assert.deepEqual(fileOf({ type, subject, label: "a.md" }), { subject, label: "a.md" });
	assert.equal(fileOf({ type, subject, label: "work/" }), undefined);
	assert.equal(fileOf({ type: "pi.mentions.party", subject, label: "a.md" }), undefined);
	assert.equal(fileOf({ type, subject: { path: 3 }, label: "a.md" }), undefined);
	assert.equal(fileOf({ type, subject: null, label: "a.md" }), undefined);
});

it("tells an attached file from one only named with @, by its label and the name it is stored under", () => {
	const of = (path: string, label: string) => ({ subject: { machine: "m" as never, path }, label });
	assert.ok(isAttached(of("/data/pi/uploads/s1/3fa9c21b-plan.ts", "plan.ts")));
	assert.ok(isAttached(of("C:\\Pi\\uploads\\s1\\3fa9c21b-año 1.md", "año 1.md")));
	const long = "ñ".repeat(130);
	assert.ok(isAttached(of(`/up/s1/3fa9c21b-${"ñ".repeat(121)}.md`, `${long}.md`)), "a name Pi had to cut");
	for (const [path, label] of [
		["/work/src/plan.ts", "src/plan.ts"],
		["/work/plan.ts", "plan.ts"],
		["/work/3fa9c21b-plan.ts", "3fa9c21b-plan.ts"],
		["/up/s1/3fa9c21b-plan.ts", "~/up/s1/3fa9c21b-plan.ts"],
		["/work/3fa9c21b-plan.ts", "other.ts"],
	] as const)
		assert.ok(!isAttached(of(path, label)), label);
	assert.ok(!isPreviewed(of("/work/plan.ts", "plan.ts")));
	assert.ok(!isPreviewed(of("/work/plan.pdf", "docs/plan.pdf")));
	assert.ok(isPreviewed(of("/work/a.png", "a.png")) && isPreviewed(of("/work/a.webm", "a.webm")));
	assert.ok(isPreviewed(of("/up/s1/3fa9c21b-plan.ts", "plan.ts")));
});

it("says a video's length as a player does", () => {
	assert.deepEqual([0.4, 7, 750, 3723].map(lengthOf), ["0:01", "0:07", "12:30", "1:02:03"]);
});

it("follows a file from its pick to its machine, two of one name apart, and through a send that fails", () => {
	const [one, two] = [new File(["1"], "a.png"), new File(["2"], "a.png")];
	const upload = (chip: string, label = "a.png"): Attached => ({ chip, label, file: undefined });
	const mention = (chip: string, label = "a.png"): Attached => ({
		chip,
		label,
		file: { subject: { machine: "m" as never, path: `/up/${chip}-${label}` }, label },
	});
	const shown = ({ owns }: typeof NO_LINKS) => [...owns].map(([chip, { file }]) => [chip, file === one ? 1 : 2]);
	const first = linked(NO_LINKS, [upload("c1"), upload("c2")], [one, two]);
	assert.deepEqual(shown(first), [
		["c1", 1],
		["c2", 2],
	]);
	// The second lands first.
	const landed = linked(first, [upload("c1"), mention("m2")], [one, two]);
	assert.deepEqual(shown(landed), [
		["c1", 1],
		["m2", 2],
	]);
	assert.equal(landed.owns.get("m2")!.key, first.owns.get("c2")!.key, "the same card");
	// Sent while the first uploads, and given back.
	const away = linked(landed, [], []);
	assert.equal(linked(away, [upload("c1"), mention("m2")], []).owns.get("c1")?.file, one);
	// Another file of that name, mentioned later, is not taken for it.
	assert.equal(linked(away, [mention("m9")], []).owns.has("m9"), false);
	// A chip whose file never came by.
	assert.equal(linked(NO_LINKS, [upload("c5", "b.png")], [one]).owns.size, 0);
	let many = NO_LINKS;
	for (let at = 0; at < 60; at++) many = linked(many, [upload(`x${at}`)], [new File([""], "a.png")]);
	assert.ok(many.owns.size <= 25, "few are remembered");
});
