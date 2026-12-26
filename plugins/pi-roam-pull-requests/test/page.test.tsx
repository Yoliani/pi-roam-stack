// The tab and the reader behind the badges, in a page of a real browser: the plugin's own server answers, its `gh` a
// stand-in, so what GitHub has is the case's and no account is read.
// roam-test: server test/fake-gh.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Badge } from "../badge.tsx";
import { Chip } from "../chip.tsx";
import { type Place, type PullRef, Pulls } from "../contract.ts";
import { readAnew, useSessionPulls } from "../feed.tsx";
import { ComposerReach } from "../hand.tsx";
import { Pane } from "../pane.tsx";
import { github, sessionWith, unlink } from "./pulls.node.ts";

const main = "1" as ConversationKey;
const ref: PullRef = { host: "github.com", owner: "acme", repo: "shop", number: 12 };
const CART = { number: 12, title: "Faster cart" };

/** The owner's page: only they read pull requests. The plugin's own `PullsFeed` is on it, as on every page. */
const open = () =>
	componentPage({ as: "owner", builtIns: ["mentions", "preferences", "sessions", "things", "transcript"] });

const here = (value: PullRef | undefined) =>
	({ value, replace: () => undefined }) as unknown as ViewRoute<PullRef | undefined>;

/** The page is looked at again: it reads anew what it shows. */
const look = () => document.dispatchEvent(new Event("visibilitychange"));

/** What the page asked of its sessions' pull requests, in order. */
const reads = (page: ComponentPage) =>
	page.calls.log
		.filter(({ contract, method }) => contract === Pulls.name && method === "of")
		.map(({ args }) => args[0] as { readonly places: readonly Place[]; readonly fresh: boolean })
		.map(({ places, fresh }) => `${fresh ? "fresh" : "kept"}${places[0]?.worked === true ? " worked" : ""}`);

it("keeps a later read's answer when an earlier one comes in after it", async () => {
	const Shown = ({ session }: { readonly session: SessionId }) => {
		const answer = useSessionPulls(session);
		return <p data-shown="">{answer === undefined ? "unread" : `${answer.pulls.length} pulls`}</p>;
	};
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	const shown = () => document.querySelector("[data-shown]")?.textContent;
	const slow = page.calls.holdAnswer(Pulls, "of");
	page.render(<Shown session={session} />);
	const early = (await slow.answered) as readonly { readonly pulls: readonly unknown[] }[];
	assert.deepEqual(
		early.map(({ pulls }) => pulls.length),
		[1],
		"the early answer still has it",
	);
	// Unlinked meanwhile: read anew there is none.
	await unlink(session, 12);
	await readAnew(session);
	await waitFor(() => assert.equal(shown(), "0 pulls"));
	slow.release();
	await page.loaded();
	assert.equal(shown(), "0 pulls");
});

it("reads the files again once a new commit is there", async () => {
	const page = await open();
	await github([{ ...CART, sha: "a", file: "src/a.ts" }]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(<Pane conversation={main} route={here(ref)} session={session} />);
	await page.user.click(await page.screen.findByRole("button", { name: "Files 1" }));
	await waitFor(() => assert.ok(document.querySelector('[data-pull-file="src/a.ts"]') !== null));
	await github([{ ...CART, sha: "b", file: "src/b.ts" }]);
	look();
	await waitFor(() => assert.ok(document.querySelector('[data-pull-file="src/b.ts"]') !== null));
	await page.loaded();
});

it("turns the watch of a pull request on and off, and offers none once it is merged", async () => {
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(<Pane conversation={main} route={here(ref)} session={session} />);
	const control = await page.screen.findByRole("switch", { name: "Watch" });
	assert.equal(control.getAttribute("aria-checked"), "false");
	await page.user.click(control);
	await waitFor(() => assert.equal(control.getAttribute("aria-checked"), "true"));
	await page.loaded();
	await page.user.click(control);
	await waitFor(() => assert.equal(control.getAttribute("aria-checked"), "false"));
	await page.loaded();
	await github([{ ...CART, state: "MERGED" }]);
	look();
	await waitFor(() => assert.equal(page.screen.queryByRole("switch"), null));
	await page.loaded();
});

it("writes the failing checks in the chat's composer, while one shows", async () => {
	const written: unknown[] = [];
	const insert = (value: unknown) => void written.push(value);
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(
		<>
			<ComposerReach
				focus={() => undefined}
				insert={insert}
				where={{ workspace: page.team, session, conversation: main }}
			/>
			<Pane conversation={main} route={here(ref)} session={session} />
			<Pane conversation={"2" as ConversationKey} route={here(ref)} session={session} />
		</>,
	);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-pull-check]").length, 2));
	await page.loaded();
	// The other conversation has no composer on screen.
	const [button, ...others] = page.screen.getAllByRole("button", { name: "Ask the agent" });
	assert.equal(others.length, 0);
	await page.user.click(button as HTMLElement);
	assert.deepEqual(written, [
		"Checks fail on https://github.com/acme/shop/pull/12: CI / test. Read their logs, find the cause and fix it.",
	]);
});

it("shows the number and status under the message box, and the others on a press, each a link to its tab", async () => {
	const page = await open();
	await github([
		{ ...CART, passing: true },
		{ number: 9, title: "Coupons" },
	]);
	const session = await sessionWith(page.team, { linked: [12], kept: [9] });
	page.render(
		<Chip
			focus={() => undefined}
			insert={() => undefined}
			where={{ workspace: page.team, session, conversation: main }}
		/>,
	);
	const link = await page.screen.findByRole("link", { name: "Pull request #12: Faster cart · Waiting for review" });
	assert.equal(link.textContent, "#12Waiting for review");
	assert.match(link.getAttribute("href") ?? "", /\/~side\/edgardo\.pulls\.pane\/github\.com\/acme\/shop\/12\?/);
	await page.loaded();
	const more = page.screen.getByRole("button", { name: "1 more pull request" });
	assert.equal(more.dataset.status, "failing");
	await page.user.click(more);
	const row = await page.screen.findByRole("link", { name: "Pull request #9: Coupons · Checks failed" });
	assert.match(row.getAttribute("href") ?? "", /\/~side\/edgardo\.pulls\.pane\/github\.com\/acme\/shop\/9\?/);
});

it("says a session's agent works there, and reads once anew when it ends, however many parts show it", async () => {
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	const show = (working: boolean) =>
		page.render(
			<>
				<Badge session={session} working={working} />
				<Badge session={session} working={working} />
			</>,
		);
	show(false);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-pull-badge]").length, 2));
	await page.loaded();
	assert.ok(reads(page).every((read) => read === "kept"));
	show(true);
	await waitFor(() => {
		look();
		assert.equal(reads(page).at(-1), "kept worked");
	});
	show(false);
	await waitFor(() => assert.ok(reads(page).some((read) => read.startsWith("fresh"))));
	await page.loaded();
	assert.deepEqual(
		reads(page).filter((read) => read.startsWith("fresh")),
		["fresh worked"],
	);
});
