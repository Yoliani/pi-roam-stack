// The plugin in the real coding app's sidebar, on page stand-ins: machines fold open to their projects and sessions,
// and "All places" brings the usual tree back.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, epochOf, ordered } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { MachineRow, Machines, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionWorkspace,
	SubagentRow,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor, within } from "@testing-library/dom";
import { RemoteSessions } from "../remote.ts";
import { AllProjects, AllSessions } from "../selections.ts";
import web from "../web.tsx";

const pi = ids.workspace("pi");
const mac = ids.thing("mac", ThisDevice);
const vps = ids.thing("vps", ThisDevice);
const machine = (id: string, name: string) => ({
	machine: id,
	name,
	sortName: name.toLowerCase(),
	access: "use",
	agentsWork: true,
	status: "ready",
});
const project = ids.workspace("shop");
const s1 = ids.workspace("s1");
const s2 = ids.workspace("s2");
const remote1 = ids.workspace("remote-1");
const elsewhere = ids.workspace("remote-p");

const machines = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), [
	machine(mac, "This device"),
	machine(vps, "ovh-vps"),
] as never);
const byConversation = { key: ["conversation"], order: ["conversation"] } as const;
const talks = standInRows("talks", ordered(ConversationInfo, byConversation), []);
const settings = standInRows("settings", ordered(ConversationSetting, byConversation), []);
const agents = standInRows("agents", ordered(SubagentRow, byConversation), []);

function Page() {
	return (
		<>
			<PageView current page={usePageView()} />
			<Panel />
		</>
	);
}

/** Draws the panel the address names, as the chrome's frame does (it is not on this page). */
function Panel() {
	const shown = useModalRouteView();
	const place = useHostedRoute(
		shown.kind === "modal-route" ? shown.modalRoute.route : undefined,
		shown.kind === "modal-route" ? shown.piece : [],
		shown.kind === "modal-route" ? shown.onPiece : () => undefined,
	);
	if (shown.kind !== "modal-route" || place === undefined) return null;
	const { component: View } = shown.modalRoute;
	return <View close={() => closeModalRoute()} route={place as never} />;
}
let page: PageStandIns;
afterEach(() => page.close(context));

const session = (workspace: typeof s1, name: string) => ({
	workspace,
	kind: SessionWorkspace.name,
	name,
	facts: { touchedAt: epochOf(Date.now()) },
	things: [
		{ thing: ids.thing(`agent-${workspace}`, AgentKind), kind: AgentKind.name, name: "Agent", ticks: ["read"] },
	],
});

it("shows each session under its machine, folds, and keeps the usual tree", async () => {
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				makes: [SessionWorkspace.name, Project.name],
				things: [{ thing: mac, kind: ThisDevice.name, name: "This device", ticks: ["use"] }],
				children: [
					{
						workspace: project,
						kind: Project.name,
						name: "Shop",
						makes: [SessionWorkspace.name],
						children: [session(s1, "Fix cart")],
					},
					session(s2, "Loose one"),
				],
			},
			selections: [
				{ selection: AllSessions, workspace: pi, rows: [s1, s2] },
				{ selection: AllProjects, workspace: pi, rows: [project] },
			],
			serve: [
				machines,
				{
					serve: (host) =>
						host.serve(
							RemoteSessions,
							() =>
								({
									list: async () => ({
										sessions: [
											{
												id: remote1,
												name: "Remote one",
												parent: elsewhere,
												status: "failed",
												touchedAt: String(Date.now()),
											},
										],
										projects: [{ id: elsewhere, name: "Elsewhere" }],
										server: "other-pi",
										root: "other-root",
									}),
								}) as never,
							{ admit: () => constant(allow({})) } as never,
						),
				},
				talks,
				settings,
				agents,
				standIn(AgentKind, ({ thing, self }) => {
					const on = thing.includes("s2") ? vps : mac;
					return {
						conversations: talks.list(self, "conversations").value,
						model: constant(null),
						location: constant({ machine: on, folder: "/tmp" }),
						settings: settings.list(self, "settings").value,
						main: constant("root"),
						subagents: agents.list(self, "subagents").value,
						archivedSubagents: agents.list(self, "archivedSubagents").value,
					} as never;
				}),
				{
					serve: (host) =>
						host.serve(
							Machines,
							(_params, _who, _admitted, self) => ({ machines: machines.list(self, "machines").value }),
							{ admit: () => constant(allow({})) },
						),
				},
			],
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
			facets: [{ name: "edgardo.machines", facet: web }],
			answers: (call) => (call.method === "makeWorkspace" ? { workspace: s2 } : undefined),
			address: "/",
			defaultApp: CodingApp,
			allowWarnings: "stand-ins",
			expectErrors: "other plugins' servers are not served here",
		},
		context,
	);
	page.render(<Page />);
	const under = (name: string) => document.querySelector(`[data-machine="${name}"]`);
	const sessionsUnder = (name: string) =>
		[...(under(name)?.querySelectorAll("[data-machine-session]") ?? [])].map((row) =>
			row.getAttribute("data-machine-session"),
		);
	await waitFor(() => {
		assert.deepEqual(sessionsUnder("This device"), [s1]);
		assert.deepEqual(sessionsUnder("ovh-vps"), [s2]);
	});
	// The Pi on another machine lists its sessions under that machine, with the project each is in.
	await waitFor(() => assert.match(under("ovh-vps")?.textContent ?? "", /ElsewhereRemote one/));
	// A remote project is a folder: it folds, and it and its sessions open in this page's own address, never by a new tab
	// or another origin (the Mac app opens another window for those).
	const other = within(under("ovh-vps") as HTMLElement);
	await page.user.click(other.getByRole("button", { name: "Hide what is in Elsewhere" }));
	await waitFor(() => assert.ok(document.querySelector("[data-remote-session]") === null));
	// Folded, a dot says what goes on inside.
	assert.ok(document.querySelector('[data-remote-project] [data-inside="failed"]') !== null);
	await page.user.click(other.getByRole("button", { name: "Show what is in Elsewhere" }));
	await waitFor(() => assert.ok(document.querySelector("[data-remote-session]") !== null));
	const panel = () => document.querySelector<HTMLElement>("[data-remote-panel]");
	const links = [...(under("ovh-vps")?.querySelectorAll<HTMLAnchorElement>("a[href*='modal=']") ?? [])];
	assert.equal(links.length, 2);
	for (const link of links) {
		assert.equal(link.origin, location.origin);
		assert.equal(link.target, "");
	}
	await page.user.click(other.getByRole("link", { name: /^Remote one/ }));
	await waitFor(() => assert.equal(panel()?.getAttribute("data-remote-panel"), "session"));
	assert.equal(panel()?.getAttribute("aria-label"), "ovh-vps");
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(panel() === null));
	await page.user.click(other.getByRole("link", { name: "Elsewhere" }));
	await waitFor(() => assert.equal(panel()?.getAttribute("data-remote-panel"), "project"));
	assert.equal(panel()?.parentElement?.tagName, "MAIN");
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(panel() === null));
	// The project shows under the machine its session runs on, and only there.
	assert.ok(under("This device")?.querySelector(`[data-machine-place="${project}"]`) !== null);
	assert.ok(under("ovh-vps")?.querySelector("[data-machine-place]") === null);
	// The project folds, then the machine.
	const mine = within(under("This device") as HTMLElement);
	await page.user.click(mine.getByRole("button", { name: "Hide what is in Shop" }));
	await waitFor(() => assert.deepEqual(sessionsUnder("This device"), []));
	await page.user.click(mine.getByRole("button", { name: "Show what is in Shop" }));
	await waitFor(() => assert.deepEqual(sessionsUnder("This device"), [s1]));
	await page.user.click(under("ovh-vps")?.querySelector("button[aria-expanded]") as HTMLElement);
	await waitFor(() => assert.deepEqual(sessionsUnder("ovh-vps"), []));
	// The usual tree, its Archive included, stays on the page; "All places" is what hides or shows it.
	assert.ok(document.querySelector("[data-coding-places] [data-coding-archive]") !== null);
	assert.ok(document.querySelector('[data-machines-places="folded"]') !== null);
	await page.user.click(page.screen.getByRole("button", { name: "All places" }));
	await waitFor(() => assert.ok(document.querySelector('[data-machines-places="open"]') !== null));
	assert.deepEqual(page.log.calls, [], "the sidebar changes nothing");
	// "+" on a project opens the app's own location window, titled for the project; a pick makes the session there
	// and opens it.
	await page.user.click(document.querySelector(`[data-place-new="${project}"]`) as HTMLElement);
	await waitFor(() => assert.ok(document.body.textContent?.includes("New session in Shop")));
	const pick = [...document.querySelectorAll("[role='option']")].find((e) =>
		e.textContent?.includes("Scratch folder"),
	);
	await page.user.click(pick as HTMLElement);
	await waitFor(() => assert.match(page.history.url, new RegExp(s2)));
	const calls = page.log.calls as unknown as readonly { method?: string; args?: unknown }[];
	const made = calls.filter((call) => call.method === "makeWorkspace");
	assert.equal(made.length, 1);
	// In the project, not beside it.
	assert.match(JSON.stringify(made[0]), new RegExp(`"workspace":"${project}"`));
	assert.deepEqual((made[0]?.args as { input?: unknown } | undefined)?.input, {
		model: null,
		location: { kind: "scratch", machine: mac },
		nameFromFirstMessage: true,
	});
	// "+" on this device opens the same window, started on it; on another machine it starts a session of that machine's
	// own Pi, and makes none here.
	const choose = async (machine: string, what: string) => {
		await page.user.click(document.querySelector(`[data-machine-new="${machine}"]`) as HTMLElement);
		await page.user.click(await waitFor(() => within(document.body).getByRole("menuitem", { name: what })));
		// Closed for good: until then a key is the menu's.
		await waitFor(() => assert.ok(document.querySelector("[role=menu]") === null));
	};
	await choose("ovh-vps", "New session");
	await waitFor(() => assert.equal(panel()?.getAttribute("data-remote-panel"), "project"));
	assert.match(page.history.url, /\/vps\/root/);
	assert.equal(calls.filter((call) => call.method === "makeWorkspace").length, 1);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(panel() === null));
	// Its other choice is the app's own add sheet, on a new project (the stand-ins serve no project's make).
	await choose("This device", "New project…");
	const sheet = () => document.querySelector("[role=dialog]");
	await waitFor(() => assert.match(sheet()?.textContent ?? "", /New in Global/));
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(sheet() === null));
	await choose("This device", "New session");
	await waitFor(() => assert.ok(document.body.textContent?.includes("New session on This device")));
});
