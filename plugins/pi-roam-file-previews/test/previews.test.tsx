// Previews in Pi's own message box and transcript, over a real session and this device's files, in a page of a real
// browser.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { invalid, type SessionId } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	Composer,
	SessionComposer,
	type SessionSide,
	SessionSideProvider,
	Transcript,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { PreviewsRow } from "../preference.tsx";
import { CODE, DRAWING, NOTES, PAGE, pdf, TABLE } from "./samples.ts";
import { makeSession } from "./session.node.ts";
import { sayParts, seed, unseed } from "./world.node.ts";

type Place = { readonly session: SessionId; readonly conversation: ConversationKey };

const opened: unknown[] = [];
const SIDE = {
	area: "test",
	open: (entry: unknown, value: unknown) => void opened.push([(entry as { part: string }).part, value]),
} as unknown as SessionSide;

function Chat({ height = 760, width = 900, ...place }: Place & { readonly height?: number; readonly width?: number }) {
	return (
		<SessionSideProvider value={SIDE}>
			<div style={{ display: "flex", flexDirection: "column", height, width }}>
				<Transcript {...place} />
				<TranscriptDock>
					<SessionComposer {...place} />
				</TranscriptDock>
			</div>
		</SessionSideProvider>
	);
}

let folder: string | undefined;
afterEach(async () => {
	opened.length = 0;
	if (folder !== undefined) await unseed(folder);
	folder = undefined;
});

const text = (content: string) => btoa(unescape(encodeURIComponent(content)));
async function picture(width: number, height: number, color = "#2a78d6"): Promise<Blob> {
	const canvas = Object.assign(document.createElement("canvas"), { width, height });
	const draw = canvas.getContext("2d")!;
	draw.fillStyle = color;
	draw.fillRect(0, 0, width, height);
	draw.fillStyle = "#fff";
	draw.fillRect(width / 4, height / 4, width / 2, height / 2);
	return (await new Promise<Blob | null>((done) => canvas.toBlob(done)))!;
}
async function base64(blob: Blob): Promise<string> {
	return btoa([...new Uint8Array(await blob.arrayBuffer())].map((byte) => String.fromCharCode(byte)).join(""));
}
const file = (content: BlobPart, name: string, type = "") => new File([content], name, { type });

async function open(options: ComponentPageOptions = {}) {
	const page = await componentPage({ as: "owner", ...options });
	const me = { person: page.person, name: page.name };
	const place = await makeSession(
		page.team,
		me,
		Array.from({ length: 80 }, (_, at) => `Answer ${at + 1}.`),
	);
	return { page, me, place };
}

/** Files on this device, sent in messages, one message for each list of names. */
async function sent(
	{ page, me, place }: Awaited<ReturnType<typeof open>>,
	files: Record<string, string>,
	messages: readonly (readonly string[])[],
	sizes: Record<string, number> = {},
) {
	const seeded = await seed(files, sizes);
	folder = seeded.folder;
	const said = messages.map((names) => [
		"See ",
		...names.flatMap((name) => [{ path: `${folder}/${name}`, label: name.split("/").at(-1)! }, " "]),
	]);
	await sayParts(place.session, place.conversation, me, seeded.machine, said);
	return page;
}

const all = (selector: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLElement>(selector)];
const BOX = '[data-file-previews="box"]';
const SENT = '[data-file-previews="message"]';
const cards = (list: string) => all(`${list} [data-file-preview]`);
/** What a list shows: each card's state. */
const kinds = (list: string) => cards(list).map((card) => card.dataset.filePreview);
const card = (list: string, name: string) =>
	cards(list).find((each) => each.querySelector(`[title="${name}"]`) !== null)!;

/** Gives `files` to the message box as the Attach button does. */
async function attach(...files: File[]) {
	const input = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>('[data-composer-field] input[type="file"]');
		assert.ok(found !== null, "it takes files");
		return found;
	});
	const transfer = new DataTransfer();
	for (const each of files) transfer.items.add(each);
	input.files = transfer.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
	await waitFor(() => assert.ok(document.querySelector(BOX) !== null));
}

const landed = () => waitFor(() => assert.equal(all('[data-composer] [data-chip-kind="upload"]').length, 0));

/** The addresses asked that aren't this computer's: its page and its code come from two ports of it. */
const outside = () =>
	performance
		.getEntriesByType("resource")
		.map(({ name }) => new URL(name))
		.filter(({ protocol, hostname }) => protocol.startsWith("http") && !["127.0.0.1", "localhost"].includes(hostname))
		.map(String);

it("shows each kind of file in the message box and, sent, in the chat, and runs nothing in them", async () => {
	const { page, place } = await open();
	page.render(<Chat {...place} />);
	await attach(
		file(await picture(1200, 800), "photo.png", "image/png"),
		file(DRAWING, "logo.svg", "image/svg+xml"),
		file(NOTES, "notes.md"),
		file(TABLE, "orders.csv"),
		file(CODE, "export.ts"),
		file(PAGE, "report.html", "text/html"),
		file(pdf(12), "contract.pdf", "application/pdf"),
		file(new Uint8Array([80, 75, 3, 4, 0]), "backup.zip"),
		file(new Uint8Array([1, 0, 2]), "data.unknown"),
	);
	const EACH = ["picture", "picture", "text", "text", "text", "text", "plain", "plain", "plain"];
	await landed();
	const seen = async (list: string) => {
		// Each as it comes into sight.
		for (const [at, kind] of EACH.entries()) {
			cards(list)[at]!.scrollIntoView({ block: "nearest", inline: "nearest" });
			await waitFor(() => assert.equal(kinds(list)[at], kind));
		}
		assert.deepEqual(kinds(list), EACH);
		assert.match(card(list, "notes.md").textContent!, /# Export\n\n- Read the orders/);
		assert.match(card(list, "orders.csv").textContent!, /1001,Bogotá,42\.50/);
		assert.match(card(list, "report.html").textContent!, /<script>top\.ran/, "a page is text");
		assert.match(card(list, "contract.pdf").textContent!, /12 pages/);
		assert.match(card(list, "backup.zip").textContent!, /backup\.zip5 bytes/);
		assert.equal(all("script, iframe, svg image, object, embed", document.querySelector(list)!).length, 0);
	};
	await seen(BOX);
	card(BOX, "photo.png").scrollIntoView({ inline: "nearest" });
	const small = await waitFor(() => {
		const found = card(BOX, "photo.png").querySelector("img");
		assert.ok(found?.complete === true);
		return found;
	});
	assert.deepEqual([small.naturalWidth, small.naturalHeight], [288, 192], "a small copy, not the file");

	await page.user.click(await page.screen.findByRole("button", { name: "Send" }));
	await waitFor(() => assert.equal(cards(SENT).length, EACH.length));
	await seen(SENT);
	await waitFor(() => assert.equal(cards(BOX).length, 0));
	assert.equal(all('[data-transcript-user] [data-mention-type="pi.files.file"]').length, 9, "the chips stay");
	assert.equal((window as { ran?: string }).ran, undefined);
	assert.deepEqual(outside(), []);
});

it("shows how much is uploaded, why an upload failed, and one that worked at last", async () => {
	const { page, place } = await open();
	page.render(<Chat {...place} />);
	const held = page.calls.hold(Files, "attach");
	await attach(file(NOTES, "notes.md"));
	await held.made;
	await page.screen.findByRole("progressbar", { name: "Uploading, 0%" });
	await waitFor(() => assert.match(card(BOX, "notes.md").textContent!, /# Export/, "shown while it uploads"));
	assert.deepEqual(kinds(BOX), ["uploading"]);
	held.refuse(invalid("args", "The disk is full."));
	await waitFor(() => assert.deepEqual(kinds(BOX), ["failed"]));
	await waitFor(() => assert.match(card(BOX, "notes.md").textContent!, /notes\.md didn't upload\. The disk is full/));
	await page.user.click(await page.screen.findByRole("button", { name: /Retry/ }));
	await waitFor(() => assert.deepEqual(kinds(BOX), ["text"]));
	await landed();
	assert.equal(all(`${BOX} [role="progressbar"]`).length, 0);
});

it("removes a file from its card, with the mouse and with the keyboard, also while it uploads", async () => {
	const { page, place } = await open();
	page.render(<Chat {...place} />);
	const field = await page.screen.findByRole("textbox", { name: /message/i });
	await page.user.type(field, "Before");
	await attach(file("one", "one.txt"), file("two", "two.txt"), file("three", "three.txt"));
	await landed();
	await page.user.click(page.screen.getByRole("button", { name: "Remove two.txt" }));
	await waitFor(() => assert.equal(cards(BOX).length, 2));
	assert.match(field.textContent!, /Before.*one\.txt.*three\.txt/);
	assert.doesNotMatch(field.textContent!, /two\.txt/);
	page.screen.getByRole("button", { name: "Remove one.txt" }).focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(document.activeElement?.getAttribute("aria-label"), "Remove three.txt"));
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.activeElement === field, "then the text"));
	assert.equal(cards(BOX).length, 0);

	const held = page.calls.hold(Files, "attach");
	await attach(file("four", "four.txt"));
	await held.made;
	await page.user.click(await page.screen.findByRole("button", { name: "Remove four.txt" }));
	await waitFor(() => assert.equal(cards(BOX).length, 0));
	held.release();
	await page.loaded();
	assert.equal(cards(BOX).length, 0);
	assert.doesNotMatch(field.textContent!, /four/);
});

it("says so for a file that is gone, too large or no picture, and reads none of a large one", async () => {
	const world = await open();
	const { page, place } = world;
	await sent(
		world,
		{ "broken.png": text("no picture"), "here.txt": text("here") },
		[["gone.txt", "huge.png", "broken.png", "here.txt"]],
		{ "huge.png": 21_000_000 },
	);
	page.render(<Chat {...place} />);
	await waitFor(() => assert.deepEqual(kinds(SENT), ["refused", "plain", "plain", "text"]));
	assert.match(card(SENT, "gone.txt").textContent!, /isn't here/);
	assert.match(card(SENT, "huge.png").textContent!, /21 MB · Too large to preview/);
	assert.match(card(SENT, "broken.png").textContent!, /No preview for this picture/);
	const asked = page.calls.log.filter(({ method }) => method === "download").map(({ args }) => JSON.stringify(args));
	assert.ok(!asked.some((each) => each.includes("huge.png")));
});

it("says so where the machine refuses the person", async () => {
	const world = await open();
	const { page, place } = world;
	await sent(world, { "note.txt": text("secret") }, [["note.txt"]]);
	page.calls.refuseHolds(Files, "This machine is off.");
	page.render(<Chat {...place} />);
	await waitFor(() => assert.deepEqual(kinds(SENT), ["refused"]));
	assert.match(card(SENT, "note.txt").textContent!, /This machine is off/);
	assert.doesNotMatch(document.body.textContent!, /secret/);
});

it("opens what the chip opens: a picture full screen, a text beside the chat", async () => {
	const world = await open();
	const { page, place } = world;
	await sent(world, { "photo.png": await base64(await picture(600, 400)), "notes.md": text(NOTES) }, [
		["photo.png", "notes.md"],
	]);
	page.render(<Chat {...place} />);
	await waitFor(() => assert.deepEqual(kinds(SENT), ["picture", "text"]));
	await page.user.click(await page.screen.findByRole("button", { name: /^Open notes\.md, / }));
	assert.deepEqual(opened, [
		[
			"pi.files.file",
			{ machine: (opened[0] as [string, { machine: string }])[1].machine, path: `${folder}/notes.md` },
		],
	]);
	const card = await page.screen.findByRole("button", { name: /^Open photo\.png, / });
	card.focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-files-viewer]") !== null));
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-files-viewer]") === null));
	assert.equal(opened.length, 1);
});

it("keeps every card's place while it loads", async () => {
	const world = await open();
	const { page, place } = world;
	await sent(
		world,
		{
			"photo.png": await base64(await picture(600, 1800)),
			"a.txt": text("a"),
			"b.png": await base64(await picture(40, 40)),
		},
		[["photo.png"], ["a.txt", "b.png"]],
	);
	const held = page.calls.hold(Files, "info");
	page.render(<Chat {...place} />);
	await held.made;
	const heights = () => all(SENT).map((list) => list.getBoundingClientRect().height);
	await waitFor(() => assert.equal(heights().length, 2));
	const before = heights();
	assert.deepEqual(before, [240, 160]);
	held.release();
	await waitFor(() => assert.deepEqual(kinds(SENT), ["picture", "text", "picture"]));
	assert.deepEqual(heights(), before);
});

it("fills a lone picture's card on a phone, in its own shape where it fits, and doesn't move the chat", async () => {
	const world = await open({ viewport: { width: 390, height: 844, phone: true } });
	const { page, place } = world;
	const shapes = {
		"photo.png": [1600, 1000],
		"screen.png": [1600, 900],
		"tall.png": [600, 900],
		"banner.png": [1600, 300],
	};
	const files: Record<string, string> = {};
	for (const [name, [width, height]] of Object.entries(shapes))
		files[name] = await base64(await picture(width!, height!));
	await sent(
		world,
		files,
		Object.keys(shapes).map((name) => [name]),
	);
	const held = page.calls.hold(Files, "info");
	page.render(<Chat {...place} height={844} width={390} />);
	await held.made;
	await waitFor(() => assert.equal(cards(SENT).length, 4));
	const heights = () => cards(SENT).map((each) => each.getBoundingClientRect().height);
	assert.deepEqual(heights(), [200, 200, 200, 200]);
	held.release();
	/** How much of the picture its card hides, and how much of its card it leaves empty. */
	const look = async (name: string) => {
		const image = await waitFor(() => {
			// A turn of the wheel tells Pi's list to leave its end; else it goes back there.
			const wheel = new WheelEvent("wheel", { deltaY: -1, bubbles: true });
			document.querySelector("[data-transcript-scroller]")!.dispatchEvent(wheel);
			card(SENT, name).scrollIntoView({ block: "center" });
			const found = card(SENT, name).querySelector("img");
			assert.ok(found?.complete === true);
			return found;
		});
		const { width, height } = image.getBoundingClientRect();
		const shape = image.naturalWidth / image.naturalHeight / (width / height);
		const off = 1 - Math.min(shape, 1 / shape);
		return getComputedStyle(image).objectFit === "cover" ? { cut: off, empty: 0 } : { cut: 0, empty: off };
	};
	for (const name of ["photo.png", "tall.png"]) {
		const { cut, empty } = await look(name);
		assert.ok(cut < 0.02 && empty === 0, `${name}: ${cut}`);
	}
	const screen = await look("screen.png");
	assert.ok(screen.cut < 0.1 && screen.empty === 0, `16:9 loses ${screen.cut}`);
	const banner = await look("banner.png");
	assert.ok(banner.cut === 0 && banner.empty > 0, "a banner is shown whole");
	assert.deepEqual(heights(), [200, 200, 200, 200]);
});

it("reads a file only near the screen, lets its picture go, and finds it again in an old message", async () => {
	const world = await open();
	const { page, place } = world;
	const words = Array.from({ length: 45 }, () => []);
	await sent(
		world,
		{ "first.png": await base64(await picture(600, 400)), "last.png": await base64(await picture(600, 400, "#1a7")) },
		[["first.png"], ...words, ["last.png"]],
	);
	page.render(<Chat {...place} height={420} />);
	await waitFor(() => assert.deepEqual(kinds(SENT).at(-1), "picture"));
	const reads = (name: string) =>
		page.calls.log.filter(({ method, args }) => method === "download" && JSON.stringify(args).includes(name)).length;
	assert.equal(reads("first.png"), 0);
	const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
	const wheel = () => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
	await waitFor(
		() => {
			wheel();
			scroller.scrollTop = 0;
			assert.ok(card(SENT, "first.png")?.querySelector("img") != null);
		},
		{ timeout: 30_000 },
	);
	assert.equal(reads("first.png"), 1);
	await waitFor(() => assert.ok(card(SENT, "last.png")?.querySelector("img") == null, "let go off the screen"));
	await waitFor(() => {
		scroller.scrollTop = scroller.scrollHeight;
		assert.ok(card(SENT, "last.png")?.querySelector("img") != null);
	});
	assert.equal(reads("last.png"), 1, "its small copy was kept");
});

it("shows the files a new session's box holds, before anything is uploaded", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<div style={{ width: 800 }}>
			<Composer draft="start" send={async () => {}} where={{ workspace: page.team }} />
		</div>,
	);
	await attach(file(await picture(300, 200), "photo.png", "image/png"), file(NOTES, "notes.md"));
	await waitFor(() => assert.deepEqual(kinds(BOX), ["picture", "text"]));
	assert.ok(page.screen.getByRole("img", { name: /^photo\.png, .*, Uploads when you send$/ }) !== null);
	const paste = new DataTransfer();
	paste.items.add(file("pasted", "pasted.txt"));
	const field = await page.screen.findByRole("textbox", { name: /message/i });
	field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: paste, bubbles: true, cancelable: true }));
	await waitFor(() => assert.deepEqual(kinds(BOX).sort(), ["picture", "text", "text"]));
	await page.user.click(page.screen.getByRole("button", { name: "Remove photo.png" }));
	await waitFor(() => assert.deepEqual(kinds(BOX), ["text", "text"]));
	assert.ok(!page.calls.log.some(({ method }) => method === "attach"));
});

it("is gone with the person's switch, at once, and back with it", async () => {
	const world = await open();
	const { page, place } = world;
	await sent(world, { "notes.md": text(NOTES) }, [["notes.md"]]);
	page.render(
		<>
			<PreviewsRow description={undefined} label="Previews" />
			<Chat {...place} height={600} />
		</>,
	);
	await attach(file("mine", "mine.txt"));
	await waitFor(() => assert.deepEqual([kinds(SENT), kinds(BOX)], [["text"], ["text"]]));
	await landed();
	const toggle = await page.screen.findByRole("switch", { name: "Previews" });
	await page.user.click(toggle);
	await waitFor(() => assert.equal(all("[data-file-previews], [data-file-previews-place]").length, 0));
	assert.equal(all('[data-transcript-user] [data-mention-type="pi.files.file"]').length, 1, "Pi's chip is there");
	const second = page.calls.hold(Files, "attach");
	const input = document.querySelector<HTMLInputElement>('[data-composer-field] input[type="file"]')!;
	const transfer = new DataTransfer();
	transfer.items.add(file("more", "more.txt"));
	input.files = transfer.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
	await second.made;
	second.release();
	await landed();
	await page.user.click(toggle);
	await waitFor(() => assert.deepEqual([kinds(SENT), kinds(BOX)], [["text"], ["text", "text"]]));
});

it("speaks Spanish, and its buttons are large enough for a finger", async () => {
	const { page, place } = await open({ language: "es", viewport: { width: 390, height: 844, phone: true } });
	page.render(<Chat {...place} />);
	const input = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>('[data-composer-field] input[type="file"]');
		assert.ok(found !== null);
		return found;
	});
	const transfer = new DataTransfer();
	transfer.items.add(file(NOTES, "notas.md"));
	input.files = transfer.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
	const remove = await page.screen.findByRole("button", { name: "Quitar notas.md" });
	await page.screen.findByRole("list", { name: "Archivos adjuntos" });
	const { width, height } = remove.getBoundingClientRect();
	assert.ok(width >= 44 && height >= 44, `${width} × ${height}`);
	await landed();
});
