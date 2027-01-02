// What fitting the second lines costs when many rows come at once: none is read before the browser has laid the page
// out itself, all are read before any is written, each is measured once, and the first frame painted has them fitted.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { more, pulls, without } from "./pulls.tsx";
import { facts, folder } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const ROWS = 15;
const frames = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
const lines = () => [...document.querySelectorAll<HTMLElement>("[data-session-detail]")];
const lineOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest("[data-session-detail]");

/**
 * Logs each read of a size in a second line and each write of what is off there, until `end` is called. `forced`: the
 * reads that came after a write, each of which lays the page out again. `measured`: how often each line's own width was
 * read, once for each time it was measured. `early`: the reads before `drawing` said their frame is being drawn,
 * each of which has the browser lay out ahead of itself.
 */
function watch() {
	let written = false;
	let forced = 0;
	let early = 0;
	let drawing = false;
	const measured = new Map<Element, number>();
	const read = (node: Node) => {
		const line = lineOf(node);
		if (line == null) return;
		if (!drawing) early++;
		if (written) forced++;
		written = false;
		if (node === line) measured.set(line, (measured.get(line) ?? 0) + 1);
	};
	// The lines an observer of sizes still looks at, which it does again at every frame the page draws.
	const observed = new Set<Element>();
	const { observe, unobserve } = ResizeObserver.prototype;
	ResizeObserver.prototype.observe = function (
		this: ResizeObserver,
		target: Element,
		options?: ResizeObserverOptions,
	) {
		if (target.matches("[data-session-detail]")) observed.add(target);
		observe.call(this, target, options);
	};
	ResizeObserver.prototype.unobserve = function (this: ResizeObserver, target: Element) {
		observed.delete(target);
		unobserve.call(this, target);
	};
	const ofElement = Element.prototype.getBoundingClientRect;
	const ofRange = Range.prototype.getBoundingClientRect;
	const dataset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "dataset")!;
	Element.prototype.getBoundingClientRect = function (this: Element) {
		read(this);
		return ofElement.call(this);
	};
	Range.prototype.getBoundingClientRect = function (this: Range) {
		read(this.startContainer);
		return ofRange.call(this);
	};
	Object.defineProperty(HTMLElement.prototype, "dataset", {
		configurable: true,
		get(this: HTMLElement) {
			const own: DOMStringMap = dataset.get!.call(this);
			return new Proxy(own, {
				get: (target, key) => Reflect.get(target, key),
				set: (target, key, value) => {
					if (key === "off") written = true;
					return Reflect.set(target, key, value);
				},
			});
		},
	});
	return {
		/** The frame the lines came in is being drawn: from here on the browser has its own layout. */
		drawing: () => {
			drawing = true;
		},
		end: () => {
			Object.assign(ResizeObserver.prototype, { observe, unobserve });
			Element.prototype.getBoundingClientRect = ofElement;
			Range.prototype.getBoundingClientRect = ofRange;
			Object.defineProperty(HTMLElement.prototype, "dataset", dataset);
			return { early, forced, measured: [...measured.values()], observed: observed.size };
		},
	};
}

it("measures lines that come at once after the layout, all before it writes any, each once, and paints them fitted", async () => {
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look, pulls] });
	without.clear();
	more.clear();
	const mac = await thisDevice(page);
	const { machine } = await otherMachine(page, "Studio workstation upstairs", { sessions: [], projects: [] });
	const shop = await project(page, "Shop", mac, await folder("shop-cost"));
	for (let index = 0; index < ROWS; index++) {
		const id = await session(page, shop, `Reconcile the invoices ${index}`, machine);
		await facts(id, { attention: "failed", reason: "the_model_gave_no_answer" });
	}
	page.render(<Page />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-session-row] [data-pull-badge]").length, ROWS), {
		timeout: 30_000,
	});
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Shop" }));
	await waitFor(() => assert.equal(lines().length, 0));
	await page.loaded();

	// What each line has in the first frame that is painted with it.
	const first = new Map<Element, string>();
	const cost = watch();
	const seen = new MutationObserver(() => {
		const came = lines().filter((line) => !first.has(line));
		for (const line of came) first.set(line, "");
		if (came.length === 0) return;
		// A task asked for while a frame is drawn runs once that frame is painted.
		requestAnimationFrame(() => {
			cost.drawing();
			const after = new MessageChannel();
			after.port1.onmessage = () => {
				for (const line of came) first.set(line, line.getAttribute("data-off") ?? "");
				after.port1.close();
			};
			after.port2.postMessage(null);
		});
	});
	seen.observe(document.body, { subtree: true, childList: true });
	let counted: { early: number; forced: number; measured: number[]; observed: number };
	try {
		await page.user.click(page.screen.getByRole("button", { name: "Show what is in Shop" }));
		await waitFor(() => assert.equal(lines().length, ROWS));
		await page.loaded();
		await frames();
		await frames();
	} finally {
		counted = cost.end();
		seen.disconnect();
	}
	const now = lines().map((line) => line.dataset.off ?? "");
	assert.ok(
		now.every((off) => off !== ""),
		`something is off in each: ${now.join("|")}`,
	);
	assert.deepEqual(
		lines().map((line) => first.get(line)),
		now,
		"fitted in the first frame",
	);
	assert.equal(counted.early, 0, `${counted.early} reads laid the page out before the browser did`);
	assert.equal(counted.measured.length, ROWS);
	assert.deepEqual(counted.measured, Array(ROWS).fill(1), "each line is measured once");
	assert.ok(counted.forced <= 1, `${counted.forced} layouts were forced by a read after a write`);
	assert.equal(counted.observed, 0, "no fitted line is still observed");
	await page.loaded();
});
