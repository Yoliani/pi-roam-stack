// The sidebar tells Quiet look's Activity whether it says the same (`edgardo.look.activity-covered`): only grouped by
// machine.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { Machines } from "@earendil-works/pi-roam/v1/environments";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Covered, look } from "./look.ts";
import { prefer } from "./world.node.ts";
import { CODING, SIDEBAR } from "./world.ts";

/** What Look read at each render, in order. */
const told: (boolean | undefined)[] = [];
function Page() {
	const covered = useRegistry(Covered);
	if (told.at(-1) !== covered) told.push(covered);
	return <PageView current page={usePageView()} />;
}

const open = (): Promise<ComponentPage> =>
	componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });

const ready = () => document.querySelector("[data-machines-ready]") !== null;

it("leaves Activity to show beside Projects and Chats, covered until what is chosen is known", async () => {
	const page = await open();
	page.render(<Page />);
	await waitFor(() => assert.ok(ready()));
	await page.loaded();
	assert.deepEqual(told, [true, false]);
});

it("covers Activity from the page's first frame on where the sidebar is grouped by machine", async () => {
	told.length = 0;
	const page = await open();
	await prefer(page.person, "edgardo.machines.by-machine", true);
	page.render(<Page />);
	await waitFor(() => assert.ok(ready()));
	await page.loaded();
	assert.deepEqual(told, [true]);
	await prefer(page.person, "edgardo.machines.by-machine", false);
	await waitFor(() => assert.equal(told.at(-1), false));
	await page.loaded();
});

it("leaves Activity to show also where the machines can't be read", async () => {
	const page = await open();
	page.calls.refuseHolds(Machines, "the machines are away");
	page.render(<Page />);
	await waitFor(() => assert.ok(ready()));
	await waitFor(() => assert.equal(told.at(-1), false));
	await page.loaded();
});

it("uncovers it where the groups by machine can't show", async () => {
	const page = await open();
	await prefer(page.person, "edgardo.machines.by-machine", true);
	page.calls.refuseHolds(Machines, "the machines are away");
	page.render(<Page />);
	await waitFor(() => assert.equal(told.at(-1), false));
	await page.loaded();
	assert.ok(!ready());
});

it("needs no Quiet look", async () => {
	const page = await componentPage({
		as: "owner",
		address: CODING,
		builtIns: SIDEBAR,
		expectErrors: "the page notes that nobody declares the registry this plugin adds to",
	});
	page.render(<Page />);
	await waitFor(() => assert.ok(ready()));
	await page.loaded();
	assert.deepEqual(page.errors, [
		{ kind: "registry_undeclared", registry: "edgardo.look.activity-covered", plugins: ["own-0"] },
	]);
});
