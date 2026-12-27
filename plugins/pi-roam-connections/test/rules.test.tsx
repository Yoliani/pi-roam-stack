// Pi's own question, and an account's rules and menu on its service's page.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import type { AccountId, CallId, Line } from "../activity.ts";
import { BEARER } from "../added.ts";
import type { Connection, ServiceTool } from "../contract.ts";
import { ConsentDescription, ConsentForm } from "../web/consent-form.tsx";
import type { Manage } from "../web/places.ts";
import { ServicePage } from "../web/service.tsx";
import type { Connecting } from "../web/use-connect.ts";

const RULES = { read: "allow", draft: "ask", send: "never", delete: "never" } as const;
const account = (name: string, more: Partial<Connection> = {}): Connection => ({
	account: name as AccountId,
	service: "gmail",
	name,
	owner: "",
	by: "",
	standard: false,
	status: "connected",
	problem: "",
	tools: [],
	rules: RULES,
	toolRules: {},
	...more,
});
const IDLE = { now: undefined, problem: undefined } as unknown as Connecting;

async function shown(accounts: readonly Connection[], more: Partial<Parameters<typeof ServicePage>[0]> = {}) {
	const page = await componentPage({ as: "editor" });
	const done: unknown[][] = [];
	const manage = Object.fromEntries(
		["setRule", "setToolRule", "setStandard", "disconnect", "reconnect"].map((name) => [
			name,
			async (args: unknown) => void done.push([name, args]),
		]),
	) as unknown as Manage;
	page.render(
		<ServicePage
			accounts={accounts}
			activity={[]}
			connecting={IDLE}
			landed={undefined}
			manage={manage}
			onAnother={() => {}}
			onBack={() => {}}
			onClient={undefined}
			onSending={() => {}}
			onSignIn={(one) => void done.push(["signIn", one.name])}
			place={undefined}
			places={[]}
			service={accounts[0]!.service}
			takeBack={undefined}
			{...more}
		/>,
	);
	return { page, done, screen: page.screen, user: page.user };
}

it("shows the whole call and its account as plain text, and says yes to exactly that", async () => {
	const page = await componentPage({ as: "editor" });
	const input = {
		service: "gmail",
		account: "ada@example.com",
		tool: "create_draft",
		arguments: { to: "a@example.com", body: "**Hello** ![x](https://tracker.example/p.png)" },
		line: "l1",
	};
	const given: unknown[] = [];
	const props = {
		input,
		canAnswer: true,
		pending: false,
		failed: false,
		answer: async (value: unknown) => void given.push(value),
		decline: async () => {},
	};
	page.render(<ConsentForm {...(props as unknown as Parameters<typeof ConsentForm>[0])} />);
	await page.screen.findByText("Gmail · ada@example.com");
	page.screen.getByText("a@example.com");
	page.screen.getByText("**Hello** ![x](https://tracker.example/p.png)");
	await page.user.click(page.screen.getByRole("button", { name: "Allow once" }));
	await waitFor(() => assert.deepEqual(given, [{ yes: input }]));
	assert.ok(document.querySelector('img[src*="tracker.example"]') === null);
});

it("shows a mail whole, and sends exactly that", async () => {
	const page = await componentPage({ as: "editor" });
	const text = `Dear all,\n${"A line of it.\n".repeat(60)}The very end`;
	const mail = {
		from: "me@example.com",
		to: Array.from({ length: 12 }, (_one, at) => `to${at}@example.com`),
		cc: [],
		bcc: ["hidden@example.com"],
		subject: "**Hi**",
		text,
		attachments: ["list.pdf"],
		reply: true,
	};
	const input = {
		service: "gmail",
		account: "me@example.com",
		tool: "send_message",
		arguments: { draftId: "d1" },
		line: "l1",
		mail,
	};
	const given: unknown[] = [];
	const props = {
		input,
		canAnswer: true,
		pending: false,
		failed: false,
		answer: async (value: unknown) => void given.push(value),
		decline: async () => {},
	};
	page.render(<ConsentForm {...(props as unknown as Parameters<typeof ConsentForm>[0])} />);
	await page.screen.findByText("Gmail · me@example.com");
	page.screen.getByText("Cc: none");
	for (const words of [...mail.to, "hidden@example.com", "**Hi**", "list.pdf"]) page.screen.getByText(words);
	page.screen.getByText(`Goes to ${[...mail.to, ...mail.bcc].join(", ")}`);
	page.screen.getByText("Goes into an existing conversation");
	const body = page.screen.getByRole("region", { name: "Text" });
	assert.equal(body.textContent, text);
	for (let at: HTMLElement | null = body; at && at !== document.body; at = at.parentElement)
		assert.ok(
			at.scrollHeight <= at.clientHeight + 1 || getComputedStyle(at).overflowY === "visible",
			"nothing is cut",
		);
	assert.ok(page.screen.queryByRole("button", { name: /show/i }) === null);
	page.screen.getByRole("button", { name: "Don't send" });
	await page.user.click(page.screen.getByRole("button", { name: "Send" }));
	await waitFor(() => assert.deepEqual(given, [{ yes: input }]));
});

it("explains Google's question before sending is on, and never offers to always allow it", async () => {
	const sending: string[] = [];
	const { done, page, screen, user } = await shown([account("ada@example.com", { standard: true })], {
		onSending: (one) => void sending.push(one.name),
	});
	const row = within(await screen.findByRole("group", { name: "Send mail" }));
	assert.ok(row.queryByRole("button", { name: "Allow" }) === null);
	await user.click(row.getByRole("button", { name: "Ask first" }));
	await page.screen.findByText("Google asks you once more");
	assert.deepEqual([done, sending], [[], []], "nothing opens or changes before the press");
	await user.click(page.screen.getByRole("button", { name: /Allow at Google/ }));
	assert.deepEqual([done, sending], [[], ["ada@example.com"]]);
});

it("opens the default account, sums the others up, and changes one rule of one account", async () => {
	const { done, screen, user } = await shown([
		account("ada@example.com", { standard: true }),
		account("ada@work.example"),
	]);
	const read = await screen.findByRole("group", { name: "Read mail" });
	screen.getByRole("group", { name: "Write drafts" });
	assert.ok(screen.queryByRole("group", { name: /delete/i }) === null);
	const other = screen.getByRole("button", { name: /^ada@work\.example/ });
	assert.match(other.textContent ?? "", /allowed/i);
	await user.click(within(read).getByRole("button", { name: "Never" }));
	await waitFor(() =>
		assert.deepEqual(done, [["setRule", { account: "ada@example.com", kind: "read", rule: "never" }]]),
	);
});

it("makes another account the default, and disconnects only after a second press", async () => {
	const { done, page, screen, user } = await shown([
		account("ada@example.com", { standard: true }),
		account("ada@work.example"),
	]);
	const menu = async (name: string, item: string) => {
		await user.click(await screen.findByRole("button", { name: new RegExp(`^More.*${name}`) }));
		await user.click(await page.screen.findByRole("menuitem", { name: item }));
	};
	await menu("ada@work.example", "Make default");
	await waitFor(() => assert.deepEqual(done, [["setStandard", { account: "ada@work.example" }]]));
	await menu("ada@work.example", "Disconnect");
	const sheet = within(await page.screen.findByRole("dialog"));
	assert.equal(done.length, 1);
	await user.click(sheet.getByRole("button", { name: "Disconnect" }));
	await waitFor(() => assert.deepEqual(done.at(-1), ["disconnect", { account: "ada@work.example" }]));
});

it("asks for a new sign-in where one ran out", async () => {
	const { done, screen, user } = await shown([account("ada@example.com", { standard: true, status: "again" })]);
	await user.click(await screen.findByRole("button", { name: "Sign in again" }));
	assert.deepEqual(done, [["signIn", "ada@example.com"]]);
});

it("says which account every line is about", async () => {
	const line = (id: string, of: string, outcome: Line["outcome"]): Line => ({
		line: id as CallId,
		at: 1 as Line["at"],
		who: "agent",
		id: "",
		session: "",
		service: "gmail",
		account: of as AccountId,
		tool: "get_thread",
		kind: "read",
		rule: "allow",
		by: "connection",
		outcome,
	});
	const both = [account("ada@example.com", { standard: true }), account("ada@work.example")];
	const { screen } = await shown(both, {
		activity: [line("1", "ada@work.example", "done"), line("2", "ada@example.com", "refused")],
	});
	const [first, second] = within(await screen.findByRole("region", { name: "Latest" })).getAllByRole("listitem");
	assert.match(first!.textContent ?? "", /ada@work\.example · allowed/);
	assert.match(second!.textContent ?? "", /ada@example\.com · /);
});

it("offers Allow only for tools that just read", async () => {
	const tool = (name: string, reads: boolean): ServiceTool => ({
		name,
		description: "",
		inputSchema: {} as ServiceTool["inputSchema"],
		reads,
		mark: name,
	});
	const added = {
		service: "added-1",
		title: "Notes",
		url: "https://key.example.com/mcp",
		from: "",
		signIn: "key",
		header: BEARER,
	} as const;
	const { done, screen, user } = await shown([
		account("Notes", {
			service: "added-1",
			standard: true,
			added,
			tools: [tool("find", true), tool("list", true), tool("change", false)],
			toolRules: { find: { rule: "allow", mark: "old" }, list: { rule: "allow", mark: "list" } },
		}),
	]);
	const reading = await screen.findByRole("group", { name: "Look things up" });
	screen.getByText(/Mixed/);
	const others = within(screen.getByRole("group", { name: "Everything else" }));
	assert.equal(others.getByRole("button", { name: "Ask first" }).getAttribute("aria-pressed"), "true");
	assert.ok(others.queryByRole("button", { name: "Allow" }) === null);
	await user.click(others.getByRole("button", { name: "Never" }));
	await waitFor(() =>
		assert.deepEqual(done, [["setToolRule", { account: "Notes", tools: ["change"], rule: "never" }]]),
	);
	await user.click(within(reading).getByRole("button", { name: "Allow" }));
	await waitFor(() =>
		assert.deepEqual(done.at(-1), ["setToolRule", { account: "Notes", tools: ["find", "list"], rule: "allow" }]),
	);
});

/** The question for a read, as a person gets it. */
async function question(input: object) {
	const page = await componentPage({ as: "editor" });
	const given: unknown[] = [];
	const props = {
		input: { account: "ada@example.com", line: "l1", ...input },
		canAnswer: true,
		pending: false,
		failed: false,
		answer: async (value: unknown) => void given.push(value),
		decline: async () => {},
	} as unknown as Parameters<typeof ConsentForm>[0];
	page.render(
		<>
			<h3>
				<ConsentDescription input={props.input} />
			</h3>
			<ConsentForm {...props} />
		</>,
	);
	return { given, input: props.input, screen: page.screen, user: page.user };
}

it("says what a search looks for, what the agent gets, and where to change the rule", async () => {
	const { screen } = await question({
		service: "gmail",
		tool: "search_threads",
		arguments: { query: "from:maria@example.com", pageSize: 10 },
	});
	await screen.findByRole("heading", { name: "Search mail in Gmail" });
	screen.getByText("from:maria@example.com");
	screen.getByText(/^Your agent sees who wrote each mail found/);
	screen.getByText("Pi asks before each read. To change that, open Connections, Gmail, Read mail.");
});

it("says when a search has no words", async () => {
	const { screen } = await question({ service: "drive", tool: "search_files", arguments: {} });
	await screen.findByRole("heading", { name: "Search files in Google Drive" });
	screen.getByText(/^No search words: all of them count\. Your agent sees the name of each file found and/);
	screen.getByText(/Google Drive, Read files\.$/);
});

it("names the mail it would read, and says yes to that name", async () => {
	const about = { field: "threadId", title: "Offer\u202e", from: "maria@example.com", date: "2026-12-02T09:00:00Z" };
	const read = { service: "gmail", tool: "get_thread", arguments: { threadId: "t1" } };
	const { given, input, screen, user } = await question({ ...read, about });
	await screen.findByRole("heading", { name: "Read a whole conversation in Gmail" });
	screen.getByText("Offer⟨U+202E⟩");
	screen.getByText("maria@example.com");
	screen.getByText("t1");
	screen.getByText("Your agent sees every mail in it, whole.");
	await user.click(screen.getByRole("button", { name: "Allow once" }));
	await waitFor(() => assert.deepEqual(given, [{ yes: input }]));
});

it("says when it only has the ID", async () => {
	const { screen } = await question({ service: "drive", tool: "read_file_content", arguments: { fileId: "f1" } });
	await screen.findByText("Pi only has the ID here, not what it is called.");
	screen.getByText("f1");
});

it("says beside the rule for reading how many questions it means", async () => {
	const { screen } = await shown([account("ada@example.com", { standard: true, rules: { ...RULES, read: "ask" } })]);
	await screen.findByText(/^One question for each search and each mail/);
});
