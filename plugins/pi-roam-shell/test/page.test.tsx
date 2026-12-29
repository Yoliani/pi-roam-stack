// The line above the message box, the tab and a machine's list, in a page of a real browser on a real server that runs
// real commands.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type ComponentProps, useMemo, useState } from "react";
import { CommandsBar } from "../bar.tsx";
import { MachinePart } from "../machine-part.tsx";
import { type CommandId, SessionCommands } from "../own.ts";
import { Pane } from "../pane.tsx";
import { waitFor as agentWaitsFor, makeSession, openShell, start, stored, thisDevice } from "./world.node.ts";

type Route = ComponentProps<typeof Pane>["route"];

/** The tab as a session's area holds it, with the line that opens it. */
function Area({ session }: { readonly session: SessionId }) {
	const [shown, setShown] = useState<CommandId | "">("");
	const side = useMemo(
		() => ({ area: "test", open: (_entry: unknown, value: CommandId | "") => setShown(value) }) as never,
		[],
	);
	const route = { value: shown, inner: [], go: setShown, replace: setShown } as unknown as Route;
	return (
		<SessionSideProvider value={side}>
			<Pane conversation={"1" as never} route={route} session={session} />
			<CommandsBar session={session} />
		</SessionSideProvider>
	);
}

const press = async (page: ComponentPage, name: string | RegExp) => {
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const count = (selector: string) => document.querySelectorAll(selector).length;

it("shows what runs above the message box, and opens it with its output as it comes", async () => {
	const page = await componentPage({ as: "editor" });
	const session = await makeSession(page.team, page.person, "Shop");
	page.render(<Area session={session} />);
	await page.screen.findByText("Nothing runs in the background.");
	assert.equal(count("[data-shell-bar]"), 0, "nothing runs: no line");
	const long = `echo '<b>first</b>'; sleep 2; echo second; sleep 60`;
	await start(session, [long]);
	await waitFor(() => assert.match(text("[data-shell-bar]"), /echo '<b>first/), { timeout: 5_000 });
	assert.match(text("[data-shell-archive-note]"), /Archiving this session stops what still runs here/);
	await press(page, /^1 command running\. Show commands/);
	await waitFor(() => assert.match(text("[data-shell-output]"), /^<b>first<\/b>\nsecond$/), { timeout: 8_000 });
	assert.match(text("[data-shell-state]"), /Running for \d+ s/);
	await press(page, /^Stop echo/);
	await page.screen.findByText("Stopped by a person", undefined, { timeout: 8_000 });
	await waitFor(() => assert.equal(count("[data-shell-bar]"), 0));
	await press(page, /^Run echo.* again$/);
	await waitFor(() => assert.equal(count("[data-shell-bar]"), 1), { timeout: 5_000 });
	assert.equal((await stored(session))[0]!.times, 2);
	await press(page, /^Stop echo/);
	await page.screen.findByText("Stopped by a person", undefined, { timeout: 8_000 });
	await press(page, /^Remove echo/);
	await page.screen.findByText("Nothing runs in the background.");
	assert.deepEqual(await stored(session), []);
});

it("lists those that run first, says how the others ended, and works with the keyboard", async () => {
	const page = await componentPage({ as: "editor" });
	const session = await makeSession(page.team, page.person, "Shop");
	await start(session, ["true", "exit 3", "sleep 61", "sleep 62"]);
	page.render(<Area session={session} />);
	await waitFor(() => assert.match(text("[data-shell-bar]"), /2 commands running/), { timeout: 5_000 });
	await waitFor(() => assert.match(document.body.textContent!, /Finished.*|Exit code 3/));
	const rows = [...document.querySelectorAll("[data-shell-command]")].map((row) => row.textContent!);
	assert.equal(rows.length, 4);
	assert.match(rows[0]!, /sleep 6[12]Running/);
	assert.match(rows[1]!, /sleep 6[12]Running/);
	assert.ok(rows.slice(2).some((row) => /^exit 3Exit code 3/.test(row)));
	assert.ok(rows.slice(2).some((row) => /^trueFinished/.test(row)));
	document.querySelector<HTMLElement>("[data-shell-command] button")!.focus();
	await page.user.keyboard("{Enter}");
	await page.screen.findByText("Nothing printed yet.");
	await press(page, "All commands");
	assert.equal(count("[data-shell-command]"), 4);
	for (const name of ["Stop sleep 61", "Stop sleep 62"]) await press(page, name);
	await waitFor(() => assert.equal(count("[data-shell-bar]"), 0), { timeout: 8_000 });
});

it("shows a named shell with what it runs, and at rest without a line above the message box", async () => {
	const page = await componentPage({ as: "editor", language: "es" });
	const session = await makeSession(page.team, page.person, "Shop");
	page.render(<Area session={session} />);
	await openShell(session, "work", "echo hola; sleep 2; echo listo");
	await page.screen.findByText("Shell, ejecuta echo hola; sleep 2; echo listo", undefined, { timeout: 5_000 });
	await waitFor(() => assert.equal(count("[data-shell-bar]"), 1));
	await page.screen.findByText("Shell abierta, no hay nada en marcha", undefined, { timeout: 8_000 });
	await waitFor(() => assert.equal(count("[data-shell-bar]"), 0));
	await page.user.click(document.querySelector("[data-shell-command] button")!);
	await waitFor(() => assert.equal(text("[data-shell-output]"), "$ echo hola; sleep 2; echo listo\nhola\nlisto"));
	assert.ok(page.screen.queryByRole("button", { name: /^Reiniciar/ }) === null);
	await press(page, "Cerrar la shell work");
	await page.screen.findByText("Lo detuvo una persona", undefined, { timeout: 8_000 });
	assert.ok(page.screen.queryByRole("button", { name: /de nuevo$/ }) === null);
});

it("lets a viewer watch and not stop", async () => {
	const page = await componentPage({ as: "viewer" });
	const session = await makeSession(page.team, null, "Shop");
	const [id] = await start(session, ["echo seen; sleep 5"]);
	page.render(<Area session={session} />);
	await press(page, /^1 command running/);
	await waitFor(() => assert.equal(text("[data-shell-output]"), "seen"), { timeout: 5_000 });
	await page.screen.findByText(/You can watch, not stop/);
	assert.ok(page.screen.queryByRole("button", { name: /^Stop/ }) === null);
	await waitFor(() => assert.equal(count("[data-shell-bar]"), 0), { timeout: 10_000 });
	assert.deepEqual((await stored(session))[0], { id, running: false, why: "", exit: "0", times: 1 });
});

it("offers to move what the agent waits for, by a button and by Ctrl+B, and says when it is too late", async () => {
	const page = await componentPage({ as: "editor" });
	const session = await makeSession(page.team, page.person, "Shop");
	page.render(<Area session={session} />);
	await page.screen.findByText("Nothing runs in the background.");
	await agentWaitsFor(session, ["npm test", "sleep 90"]);
	await waitFor(() => assert.equal(count("[data-shell-call]"), 2));
	assert.match(text("[data-shell-call]"), /npm testThe agent waits for this command · Running for 1 min/);
	const inBar = () => document.querySelector<HTMLElement>("[data-shell-waiting] button")!;
	await waitFor(() => assert.equal(inBar().getAttribute("aria-label"), "Move npm test to the background"));
	assert.match(inBar().title, /^npm test\nThe agent goes on/);
	// No worker runs it here, so it is over already for all the server knows.
	const over = () => page.screen.queryAllByText(/over already/).length;
	const call = page.calls.hold(SessionCommands, "move");
	await page.user.click(inBar());
	await call.made;
	await waitFor(() => assert.equal(inBar().getAttribute("aria-busy"), "true"));
	assert.equal(inBar().getAttribute("aria-disabled"), "true");
	assert.ok(document.activeElement === inBar(), "the focus stays");
	// Neither a press nor the keys ask again meanwhile.
	await page.user.keyboard("{Enter}");
	await page.user.keyboard("{Control>}b{/Control}");
	call.release();
	await waitFor(() => assert.equal(over(), 1), { timeout: 20_000 });
	assert.equal(inBar().getAttribute("aria-busy"), "false");
	assert.match(text("[data-shell-refused] [role=alert]"), /over already/);
	assert.deepEqual(await stored(session), [], "nothing is left of the try");
	await agentWaitsFor(session, []);
	await waitFor(() => assert.equal(count("[data-shell-waiting]"), 0));
	await agentWaitsFor(session, ["make"]);
	await waitFor(() => assert.equal(count("[data-shell-waiting]"), 1));
	assert.equal(over(), 0);
	await page.user.keyboard("{Control>}b{/Control}");
	await waitFor(() => assert.equal(over(), 1), { timeout: 20_000 });
});

it("lists on a machine what runs there, whichever session started it, and stops it", async () => {
	const page = await componentPage({ as: "editor" });
	const [one, two] = [
		await makeSession(page.team, page.person, "First"),
		await makeSession(page.team, page.person, "Second"),
	];
	await start(one, ["sleep 71"]);
	await start(two, ["sleep 72"]);
	page.render(<MachinePart machine={await thisDevice()} readOnly={false} workspace={page.team} />);
	await page.screen.findByRole("link", { name: "First" });
	await page.screen.findByRole("link", { name: "Second" });
	await press(page, "Stop sleep 71");
	await waitFor(() => assert.ok(page.screen.queryByText("sleep 71") === null), { timeout: 8_000 });
	assert.equal((await stored(one))[0]!.why, "person");
	await press(page, "Stop sleep 72");
	await page.screen.findByText("None is running.", undefined, { timeout: 8_000 });
});

it("fits a phone, with room for a finger", async () => {
	const page = await componentPage({ as: "editor", viewport: { width: 402, height: 874, phone: true } });
	const session = await makeSession(page.team, page.person, "Shop");
	await agentWaitsFor(session, ["make"]);
	await start(session, [`echo ${"long".repeat(80)}; sleep 60`]);
	page.render(<Area session={session} />);
	await page.screen.findByRole("button", { name: /^1 command running/ });
	assert.equal(count("[data-shell-waiting] button"), 1);
	const check = () => {
		assert.ok(document.documentElement.scrollWidth <= window.innerWidth, "nothing runs out of the side");
		for (const button of document.querySelectorAll("button")) {
			const { height: drawn, width } = button.getBoundingClientRect();
			// A pill is as high as Pi's own; what takes the finger reaches past its edges.
			const height = Math.max(drawn, Number.parseFloat(getComputedStyle(button, "::after").height) || 0);
			assert.ok(height >= 44 && width >= 44, `${button.textContent}: ${width} by ${height}`);
		}
	};
	check();
	await press(page, /^1 command running/);
	await page.screen.findByRole("button", { name: "All commands" });
	check();
	await press(page, /^Stop echo/);
	await page.screen.findByText("Stopped by a person", undefined, { timeout: 8_000 });
	check();
});
