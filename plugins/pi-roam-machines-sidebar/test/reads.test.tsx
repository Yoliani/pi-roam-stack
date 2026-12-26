// What the page reads once for all its rows: another machine's Pi, and the person's Inbox. On a real server with a
// second machine and an agent's question of the test's own (`other-machine/`): Pi has neither without a network or a
// model.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useQuestion } from "../asked.tsx";
import { type RemoteAnswer, RemoteSessions } from "../remote.ts";
import { readAgain, useRemoteList } from "../remote-list.ts";
import { look } from "./look.ts";
import { ask } from "./world.node.ts";
import { otherMachine, SIDEBAR, session, thisDevice } from "./world.ts";

const text = () => document.querySelector("#root")?.textContent ?? "";
const calls = (page: ComponentPage, method: string) => page.calls.log.filter((call) => call.method === method).length;

function List({ root, machine }: { readonly root: WorkspaceId; readonly machine: MachineId }) {
	const { answer, error } = useRemoteList(root, machine);
	return <p>{answer?.sessions.map(({ name }) => name).join() ?? error ?? "reading"}</p>;
}

it("reads a machine's Pi once for everything that shows it, and anew after something was made there", async () => {
	const has = (name: string): RemoteAnswer => ({ sessions: [{ id: "s", name }], projects: [] });
	const page = await componentPage({ as: "owner", builtIns: SIDEBAR, facets: [look] });
	const { machine, change } = await otherMachine(page, "vps", has("old"));
	const first = page.calls.holdAnswer(RemoteSessions, "list");
	page.render(
		<>
			<List machine={machine} root={page.pi} />
			<List machine={machine} root={page.pi} />
		</>,
	);
	await first.made;
	await first.answered;
	window.dispatchEvent(new Event("focus"));
	// Made while the first read is still out: that one may not have it.
	await change(has("new"));
	assert.equal(calls(page, "list"), 1);
	await readAgain(machine);
	await waitFor(() => assert.equal(text(), "newnew"));
	first.release();
	await page.loaded();
	assert.equal(text(), "newnew");
	assert.equal(calls(page, "list"), 2, "neither the second list nor the focus read it once more");
});

it("reads the Inbox once more after a refusal, then keeps no question that may be answered", async () => {
	const page = await componentPage({ as: "owner", builtIns: SIDEBAR, facets: [look] });
	const asking = await session(page, page.pi, "Asks", await thisDevice(page));
	const Asked = () => <p>{String(useQuestion(asking)?.words ?? "nothing")}</p>;
	page.render(<Asked />);
	await page.loaded();
	assert.equal(text(), "nothing");
	await ask(asking, "Apply it now?");
	await waitFor(() => assert.equal(text(), "Apply it now?"));
	await page.loaded();
	const refuse = () => page.calls.refuse(RequestInbox, "actionablePage", new Error("the inbox is away"));
	let read = calls(page, "actionablePage");
	refuse();
	await ask(asking, "And the other region?");
	await waitFor(() => assert.equal(text(), "And the other region?"));
	await page.loaded();
	assert.equal(calls(page, "actionablePage"), read + 2);
	read += 2;
	refuse();
	refuse();
	await ask(asking, "And the last one?");
	await waitFor(() => assert.equal(text(), "nothing"));
	await page.loaded();
	assert.equal(calls(page, "actionablePage"), read + 2);
	assert.equal(text(), "nothing");
});
