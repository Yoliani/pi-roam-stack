// The sidebar tells Quiet look's Activity that it says the same (`edgardo.look.activity-covered`), and when it can't.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, BACKGROUND_CONTEXT, constant, defineFacet, ordered, plugin } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { MachineRow, Machines } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AllProjects, AllSessions } from "../selections.ts";
import web from "../web.tsx";

const pi = ids.workspace("pi");
/** As Quiet look declares and serves it; this plugin knows it by its name alone. */
const Covered = plugin("edgardo.look").registry<boolean, boolean>("activity-covered", { version: 1 });
const look = defineFacet((host) => {
	host.serve(Covered, { compose: (table) => table.some(({ value }) => value) });
});

const machines = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), []);

/** What Look read at each render, in order. */
let told: (boolean | undefined)[] = [];
function Page() {
	const covered = useRegistry(Covered);
	if (told.at(-1) !== covered) told.push(covered);
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
afterEach(() => page.close(BACKGROUND_CONTEXT));

async function open({ served, facets }: { served: boolean; facets: readonly string[] }) {
	told = [];
	const known = { "edgardo.look": look, "edgardo.machines": web };
	page = await pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root", makes: [SessionWorkspace.name] },
			selections: [
				{ selection: AllSessions, workspace: pi, rows: [] },
				{ selection: AllProjects, workspace: pi, rows: [] },
			],
			serve: served
				? [
						machines,
						{
							serve: (host) =>
								host.serve(
									Machines,
									(_params, _who, _admitted, self) => ({ machines: machines.list(self, "machines").value }),
									{ admit: () => constant(allow({})) },
								),
						},
					]
				: [],
			builtIns: [
				"things",
				"environments",
				"sessions",
				"transcript",
				"mentions",
				"layout",
				"coding",
				"commands",
				"providers",
			],
			facets: facets.map((name) => ({ name, facet: known[name as keyof typeof known] })),
			answers: () => null,
			address: "/",
			defaultApp: CodingApp,
			allowWarnings: "stand-ins",
			expectErrors: "other plugins' servers are not served here",
		},
		BACKGROUND_CONTEXT,
	);
	if (!served) page.behavior.failHolds(Machines, "the machines are away");
	page.render(<Page />);
}

const ready = () => document.querySelector("[data-machines-ready]") !== null;

it("covers Activity from the page's first frame on, also while the machines load", async () => {
	await open({ served: true, facets: ["edgardo.look", "edgardo.machines"] });
	await waitFor(() => assert.ok(ready()));
	assert.deepEqual(told, [true]);
});

it("uncovers it where the machines can't show", async () => {
	await open({ served: false, facets: ["edgardo.look", "edgardo.machines"] });
	await waitFor(() => assert.equal(told.at(-1), false));
	assert.ok(!ready());
});

it("needs no Quiet look, and Quiet look needs nothing of it", async () => {
	await open({ served: true, facets: ["edgardo.machines"] });
	await waitFor(() => assert.ok(ready()));
	await page.close(BACKGROUND_CONTEXT);
	await open({ served: true, facets: ["edgardo.look"] });
	await waitFor(() => assert.deepEqual(told, [false]));
});
