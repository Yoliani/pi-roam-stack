// The captain's screen, faces and form on page stand-ins; the coding app's session frame and the message box are fakes.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	epochOf,
	type JsonValue,
	RequestInbox,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, type MakeState } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { Composer, SessionComposer } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor, within } from "@testing-library/dom";
import { type ComponentProps, useState } from "react";
import { CaptainMake } from "../captain-make.tsx";
import { CaptainScreen } from "../captain-screen.tsx";
import { captainComposer } from "../composer.tsx";
import { Captain, type CaptainInput, CrewKind, type Files } from "../contract.ts";
import { FacePicker } from "../face-picker.tsx";
import { DRAWN_FACES } from "../faces.ts";
import { messages } from "../messages.ts";

/** The plugin's page without its sidebar, whose registries are the coding app's. */
const web = defineFacet((host, self) => {
	captainComposer(host);
	self.contribute(Translations, messages.translations);
});

const pi = ids.workspace("pi");
const captain = ids.workspace("captain");
const chat = ids.session("chat");
const helper = ids.session("helper");
const crew = ids.thing("crew", CrewKind);
const doc = (name: string) => ids.thing(name, DocumentKind);
const FILES: Files = { rules: doc("rules"), crewRules: doc("crew-rules"), plan: doc("plan") };

let page: PageStandIns;
/** The new chats asked for. */
let made = 0;
afterEach(() => page.close(context));

const session = (workspace: WorkspaceId, name: string) => ({
	workspace,
	kind: SessionWorkspace.name,
	name,
	facts: { touchedAt: epochOf(Date.now()) },
});
const chatRow = session(chat, "Web");
const document = (thing: ReturnType<typeof doc>, name: string) => ({
	thing,
	kind: DocumentKind.name,
	name,
	ticks: ["read"],
});
const archivedRow = (workspace: WorkspaceId, name: string) => ({
	workspace,
	kind: SessionWorkspace.name,
	name,
	parent: captain,
	archivedAt: epochOf(Date.now()),
});

type SessionProps = ComponentProps<typeof SessionComposer>;

type Rows = { readonly rows: readonly object[]; readonly next?: string };
type Opened = {
	readonly there?: boolean;
	readonly archived?: readonly ReturnType<typeof archivedRow>[];
	readonly ticks?: readonly string[];
	readonly documents?: readonly ReturnType<typeof document>[];
	readonly inbox?: (after: string | undefined) => Rows;
};

/** What only agents call: no page does. */
const never = async () => assert.fail("a page called it");
const AGENTS = {
	start: never,
	send: never,
	answers: never,
	stop: never,
	archive: never,
	list: never,
	describe: never,
	report: never,
};

const revision = standInValue<string>("1");

/** The Inbox, its pages as `answer` gives them. */
const inboxOf = (answer: (after: string | undefined) => Rows): StandIn => ({
	serve: (host) =>
		host.serve(
			RequestInbox,
			(_params, _who, _admitted, self) =>
				({
					revision: revision.watch(self),
					count: never,
					page: never,
					actionablePage: async ({ after }: { after?: string }) => answer(after),
				}) as never,
			{ admit: () => constant(allow({})) } as never,
		),
});

async function opened({ there = true, archived = [], ticks = ["read", "edit"], documents, inbox }: Opened = {}) {
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: captain,
						kind: Captain.name,
						name: "Storefront",
						facts: { summary: { session: chat, about: "Forms", face: "drawn:3" } },
						things: [{ thing: crew, kind: CrewKind.name, name: "Crew", ticks }, ...(documents ?? [])],
						children: [...(there ? [chatRow] : []), session(helper, "Helper")],
						archived,
					},
				],
			},
			serve: [
				standIn(CrewKind, () => ({
					...AGENTS,
					captain: () => constant(chat),
					about: () => constant("Forms"),
					files: () => constant(FILES),
					limit: () => constant(4),
					role: () => constant(null),
					setFace: async () => null,
					setLimit: async () => null,
					newChat: async () => {
						made += 1;
						return null;
					},
				})),
				inboxOf(inbox ?? (() => ({ rows: [] }))),
			],
			components: [
				componentOf(SessionFrame, ({ session }) => (
					<SessionComposer {...({ session } as object as SessionProps)} />
				)),
				componentOf(Composer, () => null),
				componentOf(LocationPicker, () => null),
				componentOf(ModelPicker, () => null),
				componentOf(SessionComposer, () => <p>The chat</p>),
			],
			builtIns: ["things"],
			facets: [{ name: "edgardo.captains", facet: web }],
			answers: () => null as JsonValue,
		},
		context,
	);
}

const show = () => page.render(<CaptainScreen {...({ workspace: captain } as ComponentProps<typeof CaptainScreen>)} />);
const calls = (method: string) =>
	(page.log.calls as unknown as readonly { method?: string; args?: unknown }[]).filter(
		(call) => call.method === method,
	);

it("shows a captain's chat, and its documents in their order with the others behind More", async () => {
	await opened({
		documents: [
			document(FILES.crewRules, "Crew rules"),
			document(doc("a"), "A note"),
			document(FILES.plan, "Plan"),
			document(FILES.rules, "Rules"),
		],
	});
	show();
	await page.screen.findByText("The chat");
	const links = await page.screen.findAllByRole("link");
	assert.deepEqual(
		links.map((link) => link.textContent),
		["Plan", "Rules", "Crew rules"],
	);
	await page.user.click(page.screen.getByRole("button", { name: "More documents" }));
	await waitFor(() => assert.equal(within(globalThis.document.body).getByRole("menuitem").textContent, "A note"));
});

it("offers to restore an archived chat, found past the archive's first page", async () => {
	const others = Array.from({ length: 60 }, (_, index) => archivedRow(ids.workspace(`old-${index}`), `Old ${index}`));
	await opened({ there: false, archived: [...others, archivedRow(chat, "Web")] });
	show();
	await page.screen.findByText(/chat is archived/);
	assert.equal(page.screen.queryByRole("button", { name: "Start a new chat" }) === null, true);
	await page.user.click(page.screen.getByRole("button", { name: "Restore its chat" }));
	await waitFor(() => assert.equal(calls("archiveWorkspace").length, 1));
	assert.deepEqual(calls("archiveWorkspace")[0]?.args, { workspace: chat, archived: false });
	page.behavior.addChild(captain, chatRow);
	await page.screen.findByText("The chat");
});

it("offers a new chat when the captain's is gone, to those who may start one", async () => {
	await opened({ there: false, archived: [archivedRow(ids.workspace("old"), "Old")] });
	show();
	await page.screen.findByText(/was deleted or moved away/);
	await page.user.click(await page.screen.findByRole("button", { name: "Start a new chat" }));
	await waitFor(() => assert.equal(made, 1));
	await page.close(context);
	await opened({ there: false, ticks: ["read"] });
	show();
	await page.screen.findByText(/was deleted or moved away/);
	assert.equal(page.screen.queryByRole("button", { name: "Start a new chat" }) === null, true);
});

const PICTURE = "data:image/png;base64,iVBORw0KGgo=";

it("offers the faces as one group: arrows move, a press picks, and an own picture stays", async () => {
	await opened();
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
	await page.user.tab();
	assert.equal(globalThis.document.activeElement?.getAttribute("aria-label"), "Your picture");
	await page.user.keyboard("{ArrowRight}{ArrowRight}");
	assert.equal(globalThis.document.activeElement?.getAttribute("aria-label"), "Orange cat");
	assert.deepEqual(picks, []);
	await page.user.keyboard("{Enter}");
	assert.deepEqual(picks, [DRAWN_FACES[1]]);
	assert.equal(radio("Orange cat").getAttribute("aria-checked"), "true");
	await page.user.click(radio("Your picture"));
	assert.deepEqual(picks, [DRAWN_FACES[1], PICTURE]);
	// Round the end, and one name each.
	await page.user.keyboard("{ArrowLeft}");
	assert.equal(globalThis.document.activeElement?.getAttribute("aria-label"), "Penguin on pink");
	const names = within(group)
		.getAllByRole("radio")
		.map((each) => each.getAttribute("aria-label"));
	assert.equal(new Set(names).size, 13);
});

const ask = (request: string, from: WorkspaceId, title: string) => ({
	request,
	type: "ask",
	conversation: { session: from, key: "main" },
	title,
	input: {},
});

it("counts what waits past the Inbox's first page, and says so when it can't be read", async () => {
	let broken = false;
	await opened({
		inbox: (after) => {
			if (broken) throw new Error("the Inbox is away");
			return after === undefined
				? { rows: [ask("r1", ids.session("elsewhere"), "Not ours"), ask("r2", chat, "Merge it?")], next: "r2" }
				: { rows: [ask("r3", helper, "Drop the index?")] };
		},
	});
	show();
	const needs = () => globalThis.document.querySelector("[data-captain-needs]");
	await waitFor(() => assert.equal(needs()?.textContent, "2Merge it?"));
	broken = true;
	revision.set("2");
	await page.screen.findByText("Couldn't read what waits for you.");
	assert.equal(needs()?.textContent, "2Merge it?", "what was read last stays");
	broken = false;
	await page.user.click(page.screen.getByRole("button", { name: "Try again" }));
	await waitFor(() => assert.equal(page.screen.queryByText("Couldn't read what waits for you.") === null, true));
});

it("starts the form from what was suggested, machine and model included", async () => {
	await opened();
	const prefill: CaptainInput = {
		purpose: "Look after the docs.",
		location: { kind: "folder", location: { machine: ids.thing("mac", ThisDevice), folder: "~/docs" } },
		model: { provider: ids.thing("p1", ModelProvider), model: ids.model("m1"), thinking: "low" },
		face: "drawn:4",
	} as CaptainInput;
	const states: MakeState<CaptainInput>[] = [];
	page.render(
		<CaptainMake
			blocked={false}
			onState={(state) => void states.push(state)}
			prefill={prefill}
			workspace={captain}
		/>,
	);
	await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
	assert.deepEqual(states.at(-1), { kind: "ready", input: prefill });
});
