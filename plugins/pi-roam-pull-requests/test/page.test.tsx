// The tab and the reader behind the badges, against a server the test plays.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, sessionOf } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionWorkspace,
	SubagentRow,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Badge } from "../badge.tsx";
import { Chip } from "../chip.tsx";
import { type Place, type PullDetail, type PullFile, type PullRef, Pulls, type SessionPulls } from "../contract.ts";
import { PullsFeed, readAnew, useSessionPulls } from "../feed.tsx";
import { ComposerReach } from "../hand.tsx";
import { Pane } from "../pane.tsx";

const byConversation = { key: ["conversation"], order: ["conversation"] } as const;
const talks = standInRows("talks", ordered(ConversationInfo, byConversation), []);
const settings = standInRows("settings", ordered(ConversationSetting, byConversation), []);
const agents = standInRows("agents", ordered(SubagentRow, byConversation), []);

const main = "1" as ConversationKey;
const ref: PullRef = { host: "github.com", owner: "acme", repo: "shop", number: 12 };
const DETAIL: PullDetail = {
	ref,
	url: "https://github.com/acme/shop/pull/12",
	title: "Faster cart",
	state: "open",
	checks: "failing",
	review: "none",
	conflicts: false,
	head: "faster-cart",
	base: "main",
	additions: 1,
	deletions: 0,
	files: 1,
	author: "ana",
	createdAt: "2026-01-01T00:00:00Z",
	body: "",
	commits: 1,
	sha: "a",
	labels: [],
	allChecks: [{ name: "test", group: "CI", state: "failing", url: "" }],
	reviewers: [],
	said: [],
	saidBefore: 0,
};

let page: PageStandIns;
afterEach(() => page.close(context));

/** The page of one session, `parts` answering what it asks. */
async function open(
	name: string,
	node: (session: ReturnType<typeof sessionOf>) => React.ReactNode,
	parts: {
		readonly of?: (fresh: boolean, places: readonly Place[]) => Promise<SessionPulls["pulls"]>;
		readonly detail?: () => PullDetail;
		readonly files?: () => PullFile[];
	},
) {
	const workspace = ids.workspace(name);
	const session = sessionOf(workspace);
	page = await pageStandIns(
		{
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace,
						kind: SessionWorkspace.name,
						name: "Cart",
						things: [
							{
								thing: ids.thing(`agent-${name}`, AgentKind),
								kind: AgentKind.name,
								name: "Agent",
								ticks: ["read"],
							},
						],
					},
				],
			},
			builtIns: ["things", "sessions"],
			serve: [
				talks,
				settings,
				agents,
				standIn(
					AgentKind,
					({ self }) =>
						({
							conversations: talks.list(self, "conversations").value,
							model: constant(null),
							location: constant(null),
							settings: settings.list(self, "settings").value,
							main: constant(main),
							subagents: agents.list(self, "subagents").value,
							archivedSubagents: agents.list(self, "archivedSubagents").value,
						}) as never,
				),
				{
					serve: (host) =>
						host.serve(
							Pulls,
							() =>
								({
									of: async ({ fresh, places }: { fresh: boolean; places: readonly Place[] }) => [
										{ session, pulls: (await parts.of?.(fresh, places)) ?? [{ pull: DETAIL, linked: true }] },
									],
									detail: async () => parts.detail?.() ?? DETAIL,
									files: async () => parts.files?.() ?? [],
									link: async () => null,
									unlink: async () => null,
								}) as never,
							{ admit: () => constant(allow({})) },
						),
				},
			],
			allowWarnings: "stand-ins",
			expectErrors: "other plugins' servers are not served here",
		},
		context,
	);
	page.render(node(session));
	return session;
}

const here = (value: PullRef | undefined) =>
	({ value, replace: () => undefined }) as unknown as ViewRoute<PullRef | undefined>;

it("keeps a later read's answer when an earlier one comes in after it", async () => {
	const Shown = ({ session }: { session: ReturnType<typeof sessionOf> }) => {
		const answer = useSessionPulls(session);
		return <p data-shown="">{answer === undefined ? "unread" : `${answer.pulls.length} pulls`}</p>;
	};
	const slow: (() => void)[] = [];
	const session = await open(
		"order",
		(session) => (
			<>
				<PullsFeed />
				<Shown session={session} />
			</>
		),
		{
			// Unlinked meanwhile: read anew there is none.
			of: async (fresh) => {
				if (fresh) return [];
				await new Promise<void>((done) => slow.push(done));
				return [{ pull: DETAIL, linked: true }];
			},
		},
	);
	const shown = () => document.querySelector("[data-shown]")?.textContent;
	await waitFor(() => assert.ok(slow.length > 0));
	await readAnew(session);
	await waitFor(() => assert.equal(shown(), "0 pulls"));
	for (const done of slow) done();
	await new Promise((done) => setTimeout(done, 100));
	assert.equal(shown(), "0 pulls");
});

it("reads the files again once a new commit is there", async () => {
	let sha = "a";
	await open("files", (session) => <Pane conversation={main} route={here(ref)} session={session} />, {
		detail: () => ({ ...DETAIL, sha }),
		files: () => [{ path: `src/${sha}.ts`, status: "added", additions: 1, deletions: 0 }],
	});
	await page.user.click(await page.screen.findByRole("button", { name: "Files 1" }));
	await waitFor(() => assert.ok(document.querySelector('[data-pull-file="src/a.ts"]') !== null));
	sha = "b";
	document.dispatchEvent(new Event("visibilitychange"));
	await waitFor(() => assert.ok(document.querySelector('[data-pull-file="src/b.ts"]') !== null));
});

it("writes the failing checks in the chat's composer, while one shows", async () => {
	const written: unknown[] = [];
	const insert = (value: unknown) => void written.push(value);
	await open(
		"hand",
		(session) => (
			<>
				<ComposerReach
					focus={() => undefined}
					insert={insert}
					where={{ workspace: ids.workspace("hand"), session, conversation: main }}
				/>
				<Pane conversation={main} route={here(ref)} session={session} />
				<Pane conversation={"2" as ConversationKey} route={here(ref)} session={session} />
			</>
		),
		{},
	);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-pull-check]").length, 2));
	// The other conversation has no composer on screen.
	const [button, ...others] = page.screen.getAllByRole("button", { name: "Ask the agent" });
	assert.equal(others.length, 0);
	await page.user.click(button as HTMLElement);
	assert.deepEqual(written, [
		"Checks fail on https://github.com/acme/shop/pull/12: CI / test. Read their logs, find the cause and fix it.",
	]);
});

it("shows the number and status under the message box, and the others on a press, each a link to its tab", async () => {
	const other = {
		...DETAIL,
		ref: { ...ref, number: 9 },
		url: "https://github.com/acme/shop/pull/9",
		title: "Coupons",
	};
	await open(
		"chip",
		(session) => (
			<>
				<PullsFeed />
				<Chip
					focus={() => undefined}
					insert={() => undefined}
					where={{ workspace: ids.workspace("chip"), session, conversation: main }}
				/>
			</>
		),
		{
			of: async () => [
				{ pull: { ...DETAIL, checks: "passing", review: "required" }, linked: false },
				{ pull: other, linked: true },
			],
		},
	);
	const link = await page.screen.findByRole("link", { name: "Pull request #12: Faster cart · Waiting for review" });
	assert.equal(link.textContent, "#12Waiting for review");
	assert.match(link.getAttribute("href") ?? "", /github\.com\/acme\/shop\/12/);
	const more = page.screen.getByRole("button", { name: "1 more pull request" });
	assert.equal(more.dataset.status, "failing");
	await page.user.click(more);
	const row = await page.screen.findByRole("link", { name: "Pull request #9: Coupons · Checks failed" });
	assert.match(row.getAttribute("href") ?? "", /github\.com\/acme\/shop\/9/);
});

it("says a session's agent works there, and reads once anew when it ends, however many parts show it", async () => {
	const reads: string[] = [];
	const show = (session: ReturnType<typeof sessionOf>, working: boolean) => (
		<>
			<PullsFeed />
			<Badge session={session} working={working} />
			<Badge session={session} working={working} />
		</>
	);
	const session = await open("work", (session) => show(session, false), {
		of: async (fresh, [place]) => {
			reads.push(`${fresh ? "fresh" : "kept"}${place?.worked === true ? " worked" : ""}`);
			return [{ pull: DETAIL, linked: false }];
		},
	});
	await waitFor(() => assert.equal(document.querySelectorAll("[data-pull-badge]").length, 2));
	assert.ok(reads.every((read) => read === "kept"));
	page.render(show(session, true));
	await waitFor(() => {
		document.dispatchEvent(new Event("visibilitychange"));
		assert.equal(reads.at(-1), "kept worked");
	});
	page.render(show(session, false));
	await waitFor(() => assert.equal(reads.at(-1), "fresh worked"));
	assert.equal(reads.filter((read) => read.startsWith("fresh")).length, 1);
});
