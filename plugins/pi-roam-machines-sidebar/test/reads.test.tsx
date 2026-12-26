// What the page reads once for all its rows: another machine's Pi, and the person's Inbox.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, RequestInbox } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { AskedHold, useQuestion } from "../asked.tsx";
import { type RemoteAnswer, RemoteSessions } from "../remote.ts";
import { readAgain, useRemoteList } from "../remote-list.ts";

const pi = ids.workspace("pi");
const vps = ids.thing("vps", ThisDevice);
const s1 = ids.workspace("s1");

let page: PageStandIns;
afterEach(() => page.close(context));

async function show(stand: StandIn, node: React.ReactNode) {
	page = await pageStandIns(
		{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, serve: [stand] },
		context,
	);
	page.render(node);
}
const text = () => document.body.textContent ?? "";
const soon = () => new Promise((done) => setTimeout(done, 50));

function List() {
	const { answer, error } = useRemoteList(pi, vps);
	return <p>{answer?.sessions.map(({ name }) => name).join() ?? error ?? "reading"}</p>;
}

it("reads a machine's Pi once for everything that shows it, and anew after something was made there", async () => {
	const out: ((name: string) => void)[] = [];
	const answer = (name: string): RemoteAnswer => ({ sessions: [{ id: "s", name }], projects: [] });
	await show(
		{
			serve: (host) =>
				host.serve(
					RemoteSessions,
					() => ({ list: () => new Promise((done) => out.push((name) => done(answer(name)))) }) as never,
					{ admit: () => constant(allow({})) },
				),
		},
		<>
			<List />
			<List />
		</>,
	);
	await waitFor(() => assert.ok(out.length > 0));
	window.dispatchEvent(new Event("focus"));
	await soon();
	assert.equal(out.length, 1);
	// Made while the first read is still out: that one may not have it.
	const made = readAgain(vps);
	await waitFor(() => assert.equal(out.length, 2));
	out[1]?.("new");
	await made;
	await waitFor(() => assert.equal(text(), "newnew"));
	out[0]?.("old");
	await soon();
	assert.equal(text(), "newnew");
});

it("reads the Inbox once more after a refusal, then keeps no question that may be answered", async () => {
	const revision = standInValue<string>("0");
	let refusals = 0;
	let question = "Apply it now?";
	const Asked = () => <p>{String(useQuestion(s1)?.words ?? "nothing")}</p>;
	await show(
		{
			serve: (host) =>
				host.serve(
					RequestInbox,
					(_params, _who, _admitted, self) =>
						({
							revision: revision.watch(self),
							count: async () => 1,
							page: async () => ({ rows: [] }),
							actionablePage: async () => {
								if (refusals-- > 0) throw new Error("the inbox is away");
								return { rows: [row(question)] };
							},
						}) as never,
					{ admit: () => constant(allow({})) },
				),
		},
		<>
			<AskedHold />
			<Asked />
		</>,
	);
	await waitFor(() => assert.equal(text(), "Apply it now?"));
	refusals = 1;
	question = "And the other region?";
	revision.set("1");
	await waitFor(() => assert.equal(text(), "And the other region?"));
	refusals = 9;
	revision.set("2");
	await waitFor(() => assert.equal(text(), "nothing"));
});

const row = (question: string) => ({
	request: "request-1",
	type: "pi.things.question",
	workspace: s1,
	place: "Infra",
	asker: "Agent",
	why: "To go on",
	input: { question },
	description: question,
	rule: { kind: "first" },
	atLeast: "participant",
	raisedAt: 1,
	expiresAt: 9_000_000_000_000,
	eligible: 1,
	answered: 0,
	canAnswer: true,
	canWithdraw: false,
	outcome: null,
	available: true,
	conversation: { session: s1, key: "1" },
	youAnswered: false,
});
