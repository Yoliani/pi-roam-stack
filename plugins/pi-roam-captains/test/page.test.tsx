// The captain's screen, faces and form in a page of a real browser, on a real server: what a captain or its crew does is
// done as that agent (`captain-world.node.ts`), what a person decides is pressed or sent by the page. The coding app's
// session frame and message box are stand-ins: the real ones start the chat's worker, and what is tested stands around
// them.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type RequestId, RequestInbox, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import {
	componentOf,
	type MakeState,
	RequestSheet,
	useAction,
	useHostedRoute,
	useLinks,
	useRegistry,
	useRequest,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, type RailRow, SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { Composer, SessionComposer } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor, within } from "@testing-library/dom";
import { type ComponentProps, useCallback, useState } from "react";
import { BudgetNotice } from "../budget.tsx";
import { CaptainMake } from "../captain-make.tsx";
import { CaptainScreen } from "../captain-screen.tsx";
import { Captain, type CaptainInput, CrewKind, type GoalTerms } from "../contract.ts";
import { FacePicker } from "../face-picker.tsx";
import { avatarsIn, DRAWN_FACES, faceUrl, PACKS } from "../faces.ts";
import {
	approve,
	askAll,
	followed,
	makeCaptain,
	makeProject,
	makeProvider,
	offer,
	progress,
	propose,
	sessionsAt,
	settle,
	tellSpent,
	thisDevice,
} from "./captain-world.node.ts";

const CHAT = [
	componentOf(
		SessionFrame,
		({ session }) => <SessionComposer {...({ session } as ComponentProps<typeof SessionComposer>)} />,
		{ replaces: true },
	),
	componentOf(Composer, () => null),
	componentOf(SessionComposer, () => <p>The chat</p>),
];

/** A page and a captain "Storefront" in its Team, with its chat, not drawn yet. */
async function opened(as: ComponentPageOptions["as"] = "editor") {
	const page = await componentPage({ as, builtIns: ["things", "coding"], components: CHAT });
	return { page, ...(await makeCaptain(page.team)) };
}

const show = (page: ComponentPage, captain: WorkspaceId) =>
	page.render(<CaptainScreen {...({ workspace: captain } as ComponentProps<typeof CaptainScreen>)} />);

const by = ({ person }: ComponentPage) => ({ kind: "person", person }) as const;

const makeSession = async (page: ComponentPage, workspace: WorkspaceId, name: string): Promise<SessionId> =>
	sessionOf(
		await page.things.makeWorkspace({ kind: SessionWorkspace.name, workspace, name, input: {}, by: by(page) }),
	);

const archive = (page: ComponentPage, parent: WorkspaceId, workspace: WorkspaceId) =>
	page.things.setArchived({ workspace, parent, archived: true });

/** What the page asked of `method`, in order. */
const calls = (page: ComponentPage, method: string) =>
	page.calls.log.filter((call) => call.method === method).map(({ args }) => args[0]);

const button = (page: ComponentPage, name: string) => page.screen.findByRole("button", { name });
/** Presses the one button `name` once what the page still loads can't move it. */
const press = async (page: ComponentPage, name: string) => {
	await button(page, name);
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
const field = (page: ComponentPage, name: string) => page.screen.getByRole("textbox", { name });

const retype = async (page: ComponentPage, name: string, text: string) => {
	await page.user.clear(field(page, name));
	await page.user.type(field(page, name), text);
};

const TERMS: GoalTerms = {
	title: "Make the sign-up page fast",
	metric: { unit: "ms", baseline: 900, target: 300, direction: "down" },
	parts: null,
	proof: "npm run bench",
	crew: 9,
	budget: 5,
};

it("shows a captain's chat, and its documents in their order with the others behind More", async () => {
	const { page, captain } = await opened();
	const note = { kind: DocumentKind.name, workspace: captain, name: "A note", input: { markdown: "" }, by: by(page) };
	await page.things.make(note);
	show(page, captain);
	await page.screen.findByText("The chat");
	await page.loaded();
	assert.deepEqual(
		page.screen.getAllByRole("link").map((link) => link.textContent),
		["Plan", "Rules", "Crew rules"],
	);
	await press(page, "More documents");
	assert.equal((await page.screen.findByRole("menuitem")).textContent, "A note");
});

it("offers to restore an archived chat, found past the archive's first page", async () => {
	const { page, captain, chat } = await opened();
	// The newest archived come first: the chat goes before all of them.
	await archive(page, captain, chat);
	const names = Array.from({ length: 60 }, (_, index) => `Old ${index}`);
	for (const name of names) await archive(page, captain, await makeSession(page, captain, name));
	show(page, captain);
	await page.screen.findByText(/chat is archived/);
	const more = page.calls.log.filter(({ contract, method }) => contract.includes("archived") && method === "more");
	assert.ok(more.length > 0, "the chat is past the first page");
	await page.loaded();
	assert.ok(page.screen.queryByRole("button", { name: "Start a new chat" }) === null);
	await press(page, "Restore its chat");
	await page.screen.findByText("The chat");
	assert.deepEqual(calls(page, "archiveWorkspace"), [{ workspace: chat, archived: false }]);
});

it("offers a new chat when the captain's is gone, to those who may start one", async () => {
	const { page, captain, chat } = await opened();
	await archive(page, captain, await makeSession(page, captain, "Old"));
	await page.things.removeWorkspace({ workspace: chat });
	show(page, captain);
	await page.screen.findByText(/was deleted or moved away/);
	await press(page, "Start a new chat");
	await page.screen.findByText("The chat");
	assert.equal(calls(page, "newChat").length, 1);
});

it("offers a reader no new chat when the captain's is gone", async () => {
	const { page, captain, chat } = await opened("viewer");
	await page.things.removeWorkspace({ workspace: chat });
	show(page, captain);
	await page.screen.findByText(/was deleted or moved away/);
	await page.loaded();
	assert.ok(page.screen.queryByRole("button", { name: "Start a new chat" }) === null);
});

const PICTURE = "data:image/png;base64,iVBORw0KGgo=";

it("offers the faces as one group: arrows move, a press picks, and an own picture stays", async () => {
	const page = await componentPage({ builtIns: ["things", "coding"] });
	const picks: string[] = [];
	function Picker() {
		const [value, setValue] = useState(PICTURE);
		const pick = (face: string) => {
			picks.push(face);
			setValue(face);
		};
		return <FacePicker disabled={false} onPick={pick} value={value} />;
	}
	page.render(<Picker />);
	const group = await page.screen.findByRole("radiogroup", { name: "Face" });
	const radio = (name: string) => within(group).getByRole("radio", { name });
	assert.equal(radio("Your picture").getAttribute("aria-checked"), "true");
	// The sets are one stop, the faces the next.
	await page.user.tab();
	assert.equal(document.activeElement?.textContent, "Animals");
	await page.user.tab();
	assert.equal(document.activeElement?.getAttribute("aria-label"), "Your picture");
	await page.user.keyboard("{ArrowRight}{ArrowRight}");
	assert.equal(document.activeElement?.getAttribute("aria-label"), "Orange cat");
	assert.deepEqual(picks, []);
	await page.user.keyboard("{Enter}");
	assert.deepEqual(picks, [DRAWN_FACES[1]]);
	assert.equal(radio("Orange cat").getAttribute("aria-checked"), "true");
	await page.user.click(radio("Your picture"));
	assert.deepEqual(picks, [DRAWN_FACES[1], PICTURE]);
	// Round the end, and one name each.
	await page.user.keyboard("{ArrowLeft}");
	assert.equal(document.activeElement?.getAttribute("aria-label"), "Penguin on pink");
	const names = within(group)
		.getAllByRole("radio")
		.map((each) => each.getAttribute("aria-label"));
	assert.equal(new Set(names).size, 13);
	// Another set takes the drawn ones' place; the own picture stays, and looking around picks nothing.
	await page.user.click(page.screen.getByRole("button", { name: "Blots" }));
	within(group).getByRole("radio", { name: "Your picture" });
	assert.equal(within(group).getAllByRole("radio").length, 21);
	assert.equal(radio("Your picture").getAttribute("aria-checked"), "true");
	assert.equal(picks.length, 2);
	await page.user.click(radio("Mlem"));
	assert.equal(picks.at(-1), "winkfold:blots/mlem");
	assert.equal(radio("Mlem").getAttribute("aria-checked"), "true");
});

it("shows every avatar of the library as an image the browser can draw, and opens at the set of the chosen one", async () => {
	const page = await componentPage({ builtIns: ["things", "coding"] });
	const every = PACKS.flatMap((pack) => avatarsIn(pack));
	assert.equal(every.length, 163);
	for (const { face } of every) {
		const image = new Image();
		image.src = faceUrl(face, "");
		await image.decode();
	}
	page.render(<FacePicker disabled={false} onPick={() => {}} value="winkfold:pixels/crown" />);
	const chosen = await page.screen.findByRole("radio", { name: "Crown" });
	assert.equal(chosen.getAttribute("aria-checked"), "true");
	assert.equal(page.screen.getByRole("button", { name: "Pixels" }).getAttribute("aria-pressed"), "true");
});

const SETTINGS_BUILT_INS = [
	"things",
	"coding",
	"environments",
	"markdown-documents",
	"mentions",
	"preferences",
	"providers",
	"sessions",
	"transcript",
];

/** The captain's row menu item as the coding app runs it, and the modal route it opens as the chrome draws it. */
function RowMenu({ captain }: { readonly captain: WorkspaceId }) {
	const actions = useRegistry(CodingRailRows)?.get(Captain.name)?.actions ?? [];
	const links = useLinks();
	const { run } = useAction();
	const row = {
		kind: "workspace",
		workspace: captain,
		workspaceKind: Captain.name,
		name: "Storefront",
		path: [captain],
		presence: { kind: "present" },
	} as unknown as RailRow;
	const shown = useModalRouteView();
	return (
		<>
			{actions
				.filter((action) => action.appliesTo?.(row) ?? true)
				.map((action) => (
					<button key={action.id} onClick={() => void run((ctx) => action.run(row, ctx, links))} type="button">
						{action.id}
					</button>
				))}
			{shown.kind === "modal-route" ? <Opened shown={shown} /> : null}
		</>
	);
}

function Opened({ shown }: { readonly shown: Extract<ReturnType<typeof useModalRouteView>, { kind: "modal-route" }> }) {
	const { component: View, route: shape } = shown.modalRoute;
	const route = useHostedRoute(shape, shown.piece, shown.onPiece);
	return <View close={() => history.back()} route={route} />;
}

/** A page at `as` with the settings of a captain "Storefront" opened from its row's menu. */
async function settingsOf(as: ComponentPageOptions["as"] = "editor") {
	const page = await componentPage({ as, builtIns: SETTINGS_BUILT_INS });
	await makeProvider(page.team);
	const made = await makeCaptain(page.team);
	return { page, ...made, ...(await openSettings(page, made.captain)) };
}

/** Opens the settings of captain `captain` "Storefront" from its row's menu. */
async function openSettings(page: ComponentPage, captain: WorkspaceId) {
	page.render(<RowMenu captain={captain} />);
	await page.user.click(await page.screen.findByRole("button", { name: "edgardo.captains.settings" }));
	const window = await page.screen.findByRole("dialog", { name: "Storefront: captain settings" });
	await page.loaded();
	const part = (name: string) => within(window.querySelector<HTMLElement>(`[data-captain-settings-part="${name}"]`)!);
	return { window, part };
}

it("opens a captain's settings from its row's menu, saves each change as it is made, and closes with Back", async () => {
	const { page, captain, window, part } = await settingsOf();
	assert.match(location.search, new RegExp(`modal=edgardo\\.captains\\.settings/${captain}$`));
	const setting = (name: string) => within(window).getByRole<HTMLInputElement>("textbox", { name });
	// Enter saves, and leaving the field after it doesn't save again.
	await page.user.clear(setting("Name"));
	await page.user.type(setting("Name"), " Shop front ");
	await page.user.keyboard("{Enter}");
	await page.user.click(setting("The line under its name"));
	await page.screen.findByRole("dialog", { name: "Shop front: captain settings" });
	assert.deepEqual(calls(page, "setName"), [{ name: "Shop front" }]);
	// Leaving it saves too.
	await page.user.type(setting("The line under its name"), "Sells things");
	await page.user.click(setting("Name"));
	await waitFor(() => assert.deepEqual(calls(page, "setAbout"), [{ about: "Sells things" }]));
	await page.loaded();
	assert.equal(setting("The line under its name").value, "Sells things");
	// No name is no change, and Escape puts back what is saved without closing the window.
	await page.user.clear(setting("Name"));
	await page.user.click(setting("The line under its name"));
	assert.equal(setting("Name").value, "Shop front");
	await page.user.type(setting("The line under its name"), "!!");
	await page.user.keyboard("{Escape}");
	assert.equal(setting("The line under its name").value, "Sells things");
	assert.equal(calls(page, "setName").length + calls(page, "setAbout").length, 2);
	// A face of the library.
	await page.user.click(within(window).getByRole("button", { name: "Doodles" }));
	await page.user.click(within(window).getByRole("radio", { name: "Shy" }));
	await waitFor(() => assert.deepEqual(calls(page, "setFace"), [{ face: "winkfold:doodles/shy" }]));
	await page.loaded();
	assert.equal(within(window).getByRole("radio", { name: "Shy" }).getAttribute("aria-checked"), "true");
	// The crew limit.
	await page.user.click(part("crew").getByRole("combobox", { name: /Crew limit/ }));
	await page.user.click(await page.screen.findByRole("option", { name: "7" }));
	await waitFor(() => assert.deepEqual(calls(page, "setLimit"), [{ limit: 7 }]));
	await waitFor(() => assert.ok(window.querySelector('[data-captain-settings-limit="7"]') !== null));
	assert.deepEqual(
		part("documents")
			.getAllByRole("link")
			.map((link) => link.textContent),
		["Rules", "Crew rules", "Plan"],
	);
	history.back();
	await waitFor(() => assert.equal(page.screen.queryByRole("dialog"), null));
});

it("changes the model of the captain's own chat and of its new crew sessions, each alone", async () => {
	const { page, part } = await settingsOf();
	const pick = async (where: string) => {
		await page.user.click(part(where).getByRole("combobox", { name: "Model" }));
		await page.screen.findByRole("option", { name: /faux-thinking/ });
		await page.loaded();
		await page.user.click(page.screen.getByRole("option", { name: /faux-thinking/ }));
		await waitFor(() => assert.equal(page.screen.queryByRole("option"), null));
		await page.loaded();
	};
	await pick("chat");
	const chosen = (method: string) =>
		(calls(page, method) as { model?: { model: string } }[]).map(({ model }) => model?.model);
	assert.deepEqual(chosen("setModel"), ["faux-thinking"]);
	assert.deepEqual(chosen("setFields"), []);
	await pick("crew");
	assert.deepEqual(chosen("setModel"), ["faux-thinking"]);
	assert.deepEqual(chosen("setFields"), ["faux-thinking"]);
});

it("says why a change is refused, and keeps what was typed", async () => {
	const { page, window } = await settingsOf();
	const line = within(window).getByRole<HTMLInputElement>("textbox", { name: "The line under its name" });
	page.calls.refuse(CrewKind, "setAbout", new Error("Not now."));
	await page.user.type(line, "Sells things");
	await page.user.keyboard("{Enter}");
	assert.match((await within(window).findByRole("alert")).textContent ?? "", /Not now\./);
	assert.equal(line.value, "Sells things");
});

it("shows a reader a captain's settings without anything to change", async () => {
	const { page, window, part } = await settingsOf("viewer");
	within(window).getByText("You can look at these settings. Changing them takes Editor here.");
	for (const box of within(window).getAllByRole<HTMLInputElement>("textbox")) assert.ok(box.readOnly);
	assert.equal(within(window).queryByRole("radiogroup"), null);
	assert.equal(part("crew").queryByRole("combobox"), null);
	assert.deepEqual(
		within(window)
			.getAllByRole("button")
			.map((each) => each.getAttribute("aria-label") ?? each.textContent),
		["Close"],
	);
	await page.loaded();
});

it("lists the sessions in projects the captain follows, and stops following one", async () => {
	const page = await componentPage({ builtIns: SETTINGS_BUILT_INS });
	await makeProvider(page.team);
	const { captain } = await makeCaptain(page.team);
	const session = await makeSession(page, page.team, "Fix login");
	await followed(captain, session);
	const { window, part } = await openSettings(page, captain);
	await within(window).findByRole("link", { name: "Fix login" });
	await page.loaded();
	await page.user.click(part("followed").getByRole("button", { name: "Stop following" }));
	await waitFor(() => assert.equal(window.querySelector('[data-captain-settings-part="followed"]'), null));
	assert.deepEqual(calls(page, "unfollow"), [{ session }]);
});

/** The form as Pi's own make sheet holds it: each state it tells draws it again. */
function Form({
	told,
	...props
}: Omit<ComponentProps<typeof CaptainMake>, "onState"> & { told: (state: MakeState<CaptainInput>) => void }) {
	const [, setState] = useState<MakeState<CaptainInput>>();
	const onState = useCallback(
		(state: MakeState<CaptainInput>) => {
			told(state);
			setState(state);
		},
		[told],
	);
	return <CaptainMake {...props} onState={onState} />;
}

/** The New captain form in `workspace` for the person of `page`, and what it would make. */
async function formAt(page: ComponentPage, workspace: WorkspaceId) {
	await makeProvider(page.team);
	const states: MakeState<CaptainInput>[] = [];
	const model = {
		provider: await makeProvider(page.team),
		model: ids.model("faux-thinking"),
		thinking: "low",
	} as const;
	const told = (state: MakeState<CaptainInput>) => void states.push(state);
	page.render(
		<Form
			blocked={false}
			told={told}
			prefill={{ model, access: { role: "admin", places: [workspace] } }}
			workspace={workspace}
		/>,
	);
	await page.screen.findByRole("button", { name: /^Access/ });
	await page.loaded();
	const now = () => {
		const state = states.at(-1);
		return state?.kind === "ready" ? (state.input.access ?? null) : state;
	};
	const pick = async (name: string) => {
		await page.user.click(page.screen.getByRole("button", { name: /^Access/ }));
		await page.user.click(await page.screen.findByRole("menuitemradio", { name }));
		await page.loaded();
	};
	return { now, pick, box: () => page.screen.getByRole("button", { name: /^Access/ }) };
}

it("chooses Editor on the whole Pi for a new captain, says what each choice means, and offers the others", async () => {
	const page = await componentPage({ as: "owner", builtIns: SETTINGS_BUILT_INS });
	const docs = await makeProject(page.team, "Docs");
	const { now, pick, box } = await formAt(page, page.team);
	// Admin was suggested: it is never chosen for the person.
	assert.match(box().textContent ?? "", /Editor on the whole Pi/);
	const root = (now() as { places: WorkspaceId[] }).places;
	assert.deepEqual(now(), { role: "editor", places: root });
	assert.equal(root.length, 1);
	page.screen.getByText(/can change and delete sessions and whole projects/);
	page.screen.getByText(/become Private, and only you may have a role there/);
	assert.equal(page.screen.queryByRole("checkbox", { name: /Private/ }), null, "it is Private anyway");
	await pick("Admin on the whole Pi");
	page.screen.getByText(/nobody can promise that this captain stays the only one/);
	assert.deepEqual(now(), { role: "admin", places: root });
	await pick("Editor in projects you choose");
	assert.deepEqual(now(), { kind: "missing", line: "Choose at least one project for its access." });
	await page.user.click(page.screen.getByRole("checkbox", { name: "Docs" }));
	await page.loaded();
	assert.deepEqual(now(), { role: "editor", places: [docs] });
	await pick("Only its own place");
	assert.equal(now(), null);
	page.screen.getByRole("checkbox", { name: /Private/ });
});

for (const [as, words, offered] of [
	["admin", /You aren't an Admin of the whole Pi, so/, ["Editor in projects you choose", "Only its own place"]],
	["editor", /You aren't an Admin of the whole Pi or of any project/, ["Only its own place"]],
] as const)
	it(`offers the ${as} of a team only what they may give, and says why the rest is missing`, async () => {
		const page = await componentPage({ as, builtIns: SETTINGS_BUILT_INS });
		const { now, box } = await formAt(page, page.team);
		page.screen.getByText(words);
		assert.equal(now(), null, "nothing is chosen for them");
		await page.user.click(box());
		await page.screen.findByRole("menuitemradio", { name: "Only its own place" });
		assert.deepEqual(
			page.screen.getAllByRole("menuitemradio").map((each) => each.textContent),
			offered,
		);
		if (as !== "admin") return;
		// Whoever stands above the captain can't be shut out: they are named before it is made.
		await page.user.click(page.screen.getByRole("menuitemradio", { name: "Editor in projects you choose" }));
		await page.screen.findByText(/Admins above it can't be shut out and could steer it too: \S/);
	});

it("gives a captain access in its settings as the person, changes it and takes it back", async () => {
	const { page, part } = await settingsOf("owner");
	const press = async (name: string) => {
		await page.user.click(await part("access").findByRole("button", { name }));
		await page.loaded();
	};
	await part("access").findByText("Only its own place");
	await press("Give access…");
	await press("Give access");
	await part("access").findByText("The whole Pi");
	part("access").getByText("Editor");
	const [root] = (calls(page, "giveAccess") as { wish: { places: WorkspaceId[] } }[])[0]!.wish.places;
	assert.deepEqual(calls(page, "giveAccess"), [{ wish: { role: "editor", places: [root] } }]);
	await press("Change access…");
	await page.user.click(part("access").getByRole("button", { name: /^Access/ }));
	await page.user.click(await page.screen.findByRole("menuitemradio", { name: "Admin on the whole Pi" }));
	await press("Give access");
	await part("access").findByText("Admin");
	assert.deepEqual(calls(page, "giveAccess").at(-1), { wish: { role: "admin", places: [root] } });
	assert.deepEqual(calls(page, "setRole"), [], "the page sets no role itself: one could land late");
	await press("Take access back");
	await part("access").findByText("Its access was taken back in these settings.");
	await part("access").findByText("Only its own place");
});

it("gives what was chosen in the form once the captain has its chat, or says it isn't given and finishes it", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["things", "coding"], components: CHAT });
	const access = { role: "editor" as const, places: [page.team] };
	const first = await makeCaptain(page.team, { access });
	show(page, first.captain);
	await waitFor(() => assert.deepEqual(calls(page, "giveAccess"), [{ wish: access }]));
	await page.loaded();
	assert.equal(page.screen.queryByText(/isn't given yet/), null);
	page.render(<p>Elsewhere</p>);
	await page.screen.findByText("Elsewhere");
	// As if the page went away before it was given: the next one still knows.
	const { captain } = await makeCaptain(page.team, { access });
	page.calls.refuse(CrewKind, "giveAccess", new Error("Not now."));
	show(page, captain);
	await page.screen.findByText("What you chose as you made it isn't given yet.");
	await page.screen.findByText(/Not now\./);
	await press(page, "Finish giving access");
	await waitFor(() => assert.equal(page.screen.queryByText(/isn't given yet/), null));
	assert.equal(calls(page, "giveAccess").length, 3);
	page.render(<p>Elsewhere</p>);
	await page.screen.findByText("Elsewhere");
	show(page, captain);
	await page.screen.findByText("The chat");
	await page.loaded();
	assert.equal(calls(page, "giveAccess").length, 3, "once given, not again");
});

it("doesn't carry what was chosen for one captain over to the next one shown", async () => {
	const page = await componentPage({ as: "owner", builtIns: ["things", "coding"], components: CHAT });
	const access = { role: "editor" as const, places: [page.team] };
	const first = await makeCaptain(page.team, { access });
	const second = await makeCaptain(page.team);
	page.calls.refuse(CrewKind, "giveAccess", new Error("Not now."));
	show(page, first.captain);
	await page.screen.findByText(/isn't given yet/);
	// The same screen, as a press in the sidebar shows the other.
	show(page, second.captain);
	await waitFor(() => assert.equal(page.screen.queryByText(/isn't given yet/), null));
	await page.loaded();
	assert.equal(page.screen.queryByRole("button", { name: "Finish giving access" }), null);
	show(page, first.captain);
	await page.screen.findByText("The chat");
	await waitFor(() => assert.equal(calls(page, "giveAccess").length, 2));
});

it("finishes in its settings what was chosen in the form", async () => {
	const page = await componentPage({ as: "owner", builtIns: SETTINGS_BUILT_INS });
	await makeProvider(page.team);
	const access = { role: "editor" as const, places: [page.team] };
	const { captain } = await makeCaptain(page.team, { access });
	const { part } = await openSettings(page, captain);
	await part("access").findByText("What you chose as you made it isn't given yet.");
	await page.user.click(part("access").getByRole("button", { name: "Finish giving access" }));
	await part("access").findByRole("button", { name: "Take access back" });
	assert.equal(part("access").queryByText(/isn't given yet/), null);
});

it("offers no access while someone who is no Admin can change what comes from above, and names them", async () => {
	const page = await componentPage({ as: "owner", builtIns: SETTINGS_BUILT_INS });
	const group = await page.things.makeGroup({ name: "Writers", managedBy: { kind: "people" } });
	const by = { kind: "person", person: page.person } as const;
	const party = { kind: "group", group } as const;
	await page.things.setRole({ workspace: page.team, party, role: "editor", source: by, by });
	const { now, box } = await formAt(page, page.team);
	page.screen.getByText(/can change instructions or skills above this captain, which it reads too: Writers\./);
	assert.equal(now(), null);
	await page.user.click(box());
	await page.screen.findByRole("menuitemradio", { name: "Only its own place" });
	assert.equal(page.screen.getAllByRole("menuitemradio").length, 1);
});

it("says so when the captain's chat is archived, and keeps the rest of its settings", async () => {
	const { page, captain, chat, part } = await settingsOf();
	await archive(page, captain, chat);
	await part("chat").findByText(/archived or gone/);
	part("crew").getByRole("combobox", { name: /Crew limit/ });
});

/** An offer's form as the chat's card, the Inbox and Needs you draw it. */
function Offered({ request }: { readonly request: RequestId }) {
	return <RequestSheet requester="Storefront" state={useRequest(request)} />;
}

/** A page with the captain's one offer of a session drawn, for the project `project` names. */
async function offered(project: string) {
	const page = await componentPage({ builtIns: SETTINGS_BUILT_INS });
	await makeProvider(page.team);
	const made = await makeCaptain(page.team);
	const webshop = await makeProject(page.team, "Webshop");
	await makeProject(page.team, "Docs");
	const request = await offer(made.chat, made.captain, project);
	page.render(<Offered request={request} />);
	await page.screen.findByText("In a project");
	await page.loaded();
	return { page, ...made, webshop, request, sheet: document.body };
}

// No session's worker starts here, which gives a session its first message: these cases end where that begins. The rest is
// `offer.test.ts`'s, and the whole press `shots.ts`'s.
it("makes a session a person asked for in their project, as them, once however often its start is tried", async () => {
	const { page, captain, sheet, webshop } = await offered("webshop");
	const start = () => page.user.click(within(sheet).getByRole("button", { name: "Start in the project" }));
	for (const words of ["Not now.", "Still not."]) {
		page.calls.refuse(CrewKind, "follow", new Error(words));
		await start();
		await within(sheet).findByText(new RegExp(words));
		await page.loaded();
	}
	type Made = { kind: string; name: string; input: { location: { kind: string } } };
	const [make, ...others] = calls(page, "makeWorkspace") as Made[];
	assert.deepEqual(others, [], "one session");
	assert.deepEqual(
		[make!.kind, make!.name, make!.input.location.kind],
		[SessionWorkspace.name, "Fix login", "folder"],
	);
	const [first, second] = calls(page, "follow") as { session: string; brief: string }[];
	assert.equal(first!.brief, "Fix the login.");
	assert.deepEqual(second, first);
	assert.deepEqual(await sessionsAt(webshop), ["Fix login"]);
	assert.deepEqual(await sessionsAt(captain), ["Storefront"]);
	assert.deepEqual(calls(page, "answer"), [], "not answered before it is started");
});

it("asks which project when the captain's words name none, and says why the crew takes no more", async () => {
	const { page, sheet } = await offered("the shop thing");
	const inProject = within(sheet).getByRole<HTMLButtonElement>("button", { name: "Start in the project" });
	assert.ok(inProject.disabled || inProject.getAttribute("aria-disabled") === "true");
	within(sheet).getByText("Choose a project");
	page.calls.refuse(CrewKind, "startCrew", new Error("4 of your crew are at work."));
	await page.user.click(within(sheet).getByRole("button", { name: "Start in the crew" }));
	await within(sheet).findByText(/4 of your crew are at work\./);
	assert.deepEqual(calls(page, "startCrew"), [{ name: "Fix login", brief: "Fix the login." }]);
	assert.deepEqual([calls(page, "makeWorkspace"), calls(page, "answer")], [[], []]);
	await page.user.click(within(sheet).getByRole("button", { name: /Project/ }));
	await page.user.click(await page.screen.findByRole("menuitemradio", { name: "Docs" }));
	await page.loaded();
	assert.ok(!inProject.disabled && inProject.getAttribute("aria-disabled") !== "true");
});

it("goes on with the session it made after the card was left and drawn anew, and takes it back for Neither", async () => {
	const { page, sheet, webshop, request } = await offered("Webshop");
	page.calls.refuse(CrewKind, "follow", new Error("Not now."));
	await page.user.click(within(sheet).getByRole("button", { name: "Start in the project" }));
	await within(sheet).findByText(/Not now\./);
	page.render(<p>Elsewhere</p>);
	await page.screen.findByText("Elsewhere");
	page.render(<Offered request={request} />);
	await within(sheet).findByText(/is made but not started yet/);
	await page.loaded();
	page.calls.refuse(CrewKind, "follow", new Error("Still not."));
	await page.user.click(within(sheet).getByRole("button", { name: "Start in the project" }));
	await within(sheet).findByText(/Still not\./);
	assert.equal(calls(page, "makeWorkspace").length, 1);
	assert.deepEqual(await sessionsAt(webshop), ["Fix login"]);
	await page.loaded();
	await page.user.click(within(sheet).getByRole("button", { name: "Neither" }));
	await waitFor(() => assert.equal(calls(page, "decline").length, 1));
	assert.deepEqual(await sessionsAt(webshop), []);
});

it("makes another session once the one before was taken back", async () => {
	const { page, sheet, webshop } = await offered("Webshop");
	for (const words of ["Not now.", "Still not."]) {
		page.calls.refuse(CrewKind, "follow", new Error(words));
		await page.user.click(within(sheet).getByRole("button", { name: "Start in the project" }));
		await within(sheet).findByText(new RegExp(words));
		// As the server does where a session can't be given its first message.
		const { session } = calls(page, "follow").at(-1) as { session: SessionId };
		await archive(page, webshop, session);
		await page.loaded();
		assert.equal(within(sheet).queryByText(/is made but not started yet/), null);
	}
	assert.equal(calls(page, "makeWorkspace").length, 2);
	assert.deepEqual(await sessionsAt(webshop), []);
});

it("starts nothing when the person wants neither", async () => {
	const { page, sheet, webshop } = await offered("Webshop");
	await page.user.click(within(sheet).getByRole("button", { name: "Neither" }));
	await waitFor(() => assert.equal(calls(page, "decline").length, 1));
	assert.deepEqual(await sessionsAt(webshop), []);
});

it("counts what waits past the Inbox's first page, and says so when it can't be read", async () => {
	const { page, captain, chat } = await opened();
	const helper = await makeSession(page, captain, "Helper");
	const elsewhere = await makeSession(page, page.team, "Elsewhere");
	// The newest come first, a hundred a page: the crew's is on the second.
	await askAll(helper, ["Drop the index?"]);
	await askAll(
		elsewhere,
		Array.from({ length: 100 }, (_, index) => `Not ours ${index}`),
	);
	await askAll(chat, ["Merge it?"]);
	show(page, captain);
	const needs = () => document.querySelector("[data-captain-needs]")?.textContent;
	await waitFor(() => assert.equal(needs(), "2Merge it?"));
	await page.loaded();
	assert.ok(calls(page, "actionablePage").some((args) => (args as { after?: string }).after !== undefined));
	page.calls.refuse(RequestInbox, "actionablePage", new Error("the Inbox is away"));
	await askAll(helper, ["And the table?"]);
	await page.screen.findByText("Couldn't read what waits for you.");
	assert.equal(needs(), "2Merge it?", "what was read last stays");
	await press(page, "Try again");
	await waitFor(() => assert.ok(page.screen.queryByText("Couldn't read what waits for you.") === null));
	await waitFor(() => assert.equal(needs(), "3Merge it?"));
});

it("starts the form from what was suggested, machine and model included", async () => {
	const page = await componentPage({
		builtIns: ["things", "coding", "environments", "mentions", "preferences", "providers", "sessions", "transcript"],
	});
	const prefill: CaptainInput = {
		purpose: "Look after the docs.",
		location: { kind: "folder", location: { machine: await thisDevice(), folder: "~/docs" } },
		model: { provider: await makeProvider(page.team), model: ids.model("faux-thinking"), thinking: "low" },
		face: "drawn:4",
	};
	const states: MakeState<CaptainInput>[] = [];
	page.render(
		<CaptainMake
			blocked={false}
			onState={(state) => void states.push(state)}
			prefill={prefill}
			workspace={page.team}
		/>,
	);
	await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
	await page.loaded();
	assert.deepEqual(states.at(-1), { kind: "ready", input: prefill });
});

it("offers the goal a captain proposes above its message box, and approves it as the person changed it", async () => {
	const { page, captain, chat } = await opened();
	const before = { ...TERMS, title: "Tidy up", crew: 4 };
	await propose(chat, before);
	await approve(captain, 1, 1, before);
	// Said three times over: what is approved is the third.
	for (const crew of [7, 8, 9]) await propose(chat, { ...TERMS, crew });
	show(page, captain);
	const offer = await button(page, "Goal to approve: Make the sign-up page fast");
	assert.ok(offer.compareDocumentPosition(page.screen.getByText("The chat")) & Node.DOCUMENT_POSITION_FOLLOWING);
	await page.loaded();
	await page.user.click(offer);
	await page.screen.findByText("This raises the crew limit from 4 to 9. Approving it ends the goal at work: Tidy up");
	const approveButton = () => page.screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
	await retype(page, "Crew at work at once", "21");
	await page.screen.findByText("Enter a whole number from 1 to 20.");
	assert.ok(approveButton().disabled || approveButton().getAttribute("aria-disabled") === "true");
	await retype(page, "Crew at work at once", "3");
	await page.screen.findByText(/The crew limit stays at 4/);
	await page.user.clear(field(page, "Budget in dollars"));
	await page.user.type(field(page, "A word to the captain (optional)"), " Not the images. ");
	// By keyboard alone.
	approveButton().focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(calls(page, "agree").length, 1));
	const terms = { ...TERMS, crew: 3, budget: null };
	assert.deepEqual(calls(page, "agree"), [{ goal: 2, revision: 3, note: "Not the images.", terms }]);
	await page.screen.findByRole("button", { name: "Goal 0%", hidden: true });
	assert.equal(document.querySelector("[data-captain-limit]")?.getAttribute("data-captain-limit"), "4");
});

it("declines a proposal, and says why when the server refuses", async () => {
	const { page, captain, chat } = await opened();
	await propose(chat, TERMS);
	show(page, captain);
	await press(page, "Goal to approve");
	page.calls.refuse(CrewKind, "settle", new Error("This goal changed meanwhile."));
	await press(page, "Decline");
	assert.match((await page.screen.findByRole("alert")).textContent ?? "", /This goal changed meanwhile\./);
	await press(page, "Decline");
	await waitFor(() => assert.ok(document.querySelector("[data-goal-past='1']") !== null));
	const declined = { goal: 1, revision: 1, note: "", to: "declined" };
	assert.deepEqual(calls(page, "settle"), [declined, declined]);
	assert.match(document.querySelector("[data-goal-past='1']")?.textContent ?? "", /declined/i);
});

it("shows how far the goal is, what was recorded and spent, and pauses, changes and ends it", async () => {
	const { page, captain, chat } = await opened();
	const helper = await makeSession(page, captain, "Helper");
	await tellSpent(helper, 0, false);
	const before = { ...TERMS, title: "The one before" };
	await propose(chat, before);
	await approve(captain, 1, 1, before);
	await tellSpent(helper, 2.496, false);
	await settle(captain, 1, 2, "ended");
	await propose(chat, TERMS);
	await approve(captain, 2, 1, TERMS);
	await tellSpent(helper, 7.5, true);
	await progress(chat, { goal: 2, value: 600, note: "Smaller pictures", evidence: "commit abc" });
	show(page, captain);
	await page.screen.findByText(/Crew spent \$7\.50/);
	await page.loaded();
	await press(page, "Goal 50%");
	await page.screen.findByText("600 ms now, from 900 to 300 ms");
	await page.screen.findByText("$5.00 of $5.00 spent");
	await page.screen.findByText(/no more sessions start until you raise it/);
	await page.screen.findAllByText(/has no price in Pi/);
	const history = (await page.screen.findAllByRole("list", { name: "History", hidden: true }))[0]!;
	assert.match(history.textContent ?? "", /600 ms.*Smaller pictures.*Evidence: commit abc.*Approved/);
	assert.doesNotMatch(history.textContent ?? "", /Ended/, "another goal's history is under that goal");
	page.screen.getByText("The one before");
	await press(page, "Pause");
	await button(page, "Resume");
	assert.deepEqual(calls(page, "settle"), [{ goal: 2, revision: 2, note: "", to: "paused" }]);
	await press(page, "Change…");
	await retype(page, "Budget in dollars", "12.5");
	await press(page, "Save");
	await page.screen.findByText("$5.00 of $12.50 spent");
	const terms = { ...TERMS, budget: 12.5 };
	assert.deepEqual(calls(page, "agree"), [{ goal: 2, revision: 3, note: "", terms }]);
	await press(page, "End goal");
	await page.screen.findByText("End this goal?");
	assert.equal(calls(page, "settle").length, 1, "it asks first");
	await page.user.click(page.screen.getAllByRole("button", { name: "End goal" }).at(-1)!);
	await waitFor(() => assert.ok(document.querySelector("[data-goal-past='2']") !== null));
	assert.deepEqual(calls(page, "settle").slice(1), [{ goal: 2, revision: 4, note: "", to: "ended" }]);
});

it("shows a reader the goals without anything to decide", async () => {
	const { page, captain, chat } = await opened("viewer");
	await propose(chat, TERMS);
	show(page, captain);
	await press(page, "Goal to approve");
	await page.screen.findByText("npm run bench");
	await page.loaded();
	for (const name of ["Approve", "Decline"]) assert.ok(page.screen.queryByRole("button", { name }) === null);
	assert.ok(document.querySelector("[data-captain-proposal]") === null);
});

it("shows no goal button where there never was a goal", async () => {
	const { page, captain } = await opened();
	show(page, captain);
	await page.screen.findByText("The chat");
	await page.loaded();
	assert.ok(document.querySelector("[data-captain-goal]") === null);
});

const NOT_READ = /price of the crew's default model can't be read here/;
const OWN_CHAT = /captain's own chat isn't counted/;

it("says before the approval what a budget doesn't stop, and only while there is one", async () => {
	const { page, captain, chat } = await opened();
	await tellSpent(await makeSession(page, captain, "Helper"), 0, true);
	await propose(chat, TERMS);
	show(page, captain);
	await press(page, "Goal to approve");
	// No provider offers a model here: the price is not known, and it says that, not a guess.
	await page.screen.findByText(NOT_READ);
	page.screen.getByText(/Part of the crew's work so far has no price/);
	page.screen.getByText(OWN_CHAT);
	await page.user.clear(field(page, "Budget in dollars"));
	await waitFor(() => assert.ok(page.screen.queryByText(NOT_READ) === null));
	assert.ok(page.screen.queryByText(OWN_CHAT) === null);
	await page.user.type(field(page, "Budget in dollars"), "3");
	await page.screen.findByText(NOT_READ);
});

it("says plainly that a budget won't stop a default model without a price", async () => {
	const { page, captain, chat } = await opened();
	await makeProvider(page.team);
	await propose(chat, TERMS);
	show(page, captain);
	await press(page, "Goal to approve");
	await page.screen.findByText(
		"The crew's default model, faux-1, has no price in Pi. This budget won't count or stop its work.",
	);
	// The test's provider has no model with a price: that answer is given by hand.
	page.render(
		<>
			<p>Ready</p>
			<BudgetNotice price={{ kind: "priced" }} worked={false} />
		</>,
	);
	await page.screen.findByText("Ready");
	assert.ok(document.querySelector("[data-budget-notice]") === null);
});

it("shows a goal's budget on the captain's screen, with the work it doesn't stop", async () => {
	const { page, captain, chat } = await opened();
	const helper = await makeSession(page, captain, "Helper");
	await tellSpent(helper, 0, false);
	await propose(chat, TERMS);
	await approve(captain, 1, 1, TERMS);
	await tellSpent(helper, 1.5, true);
	show(page, captain);
	const budget = () => document.querySelector<HTMLElement>("[data-captain-budget]");
	await waitFor(() => assert.ok(budget() !== null));
	within(budget()!).getByText("Goal budget: $1.50 of $5.00 spent. The captain's own chat isn't counted.");
	within(budget()!).getByText("Part of this goal's work has no price in Pi. This budget doesn't count or stop it.");
	await settle(captain, 1, 2, "ended");
	await button(page, "Goals");
	await page.loaded();
	assert.ok(budget() === null, "none once the goal ended");
	const free = { ...TERMS, budget: null };
	await propose(chat, free);
	await approve(captain, 2, 1, free);
	await tellSpent(helper, 2, true);
	await button(page, "Goal 0%");
	await page.loaded();
	assert.ok(budget() === null, "none for a goal without one");
});

it("tells a person that a pause holds starts back", async () => {
	const { page, captain, chat } = await opened();
	await propose(chat, TERMS);
	await approve(captain, 1, 1, TERMS);
	await settle(captain, 1, 2, "paused");
	show(page, captain);
	await press(page, "Goal paused");
	await page.screen.findByText("Paused: no new sessions start until you resume or end the goal. Those at work go on.");
});

it("shows a reader the proposed budget, and what it doesn't stop", async () => {
	const { page, captain, chat } = await opened("viewer");
	await propose(chat, TERMS);
	show(page, captain);
	await press(page, "Goal to approve");
	await page.screen.findByText("$5.00");
	await page.screen.findByText(NOT_READ);
});
