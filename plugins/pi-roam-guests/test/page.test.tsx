// A guest on the page: made, set up and called as a person does it, over a real server. No bot is connected, so a call
// ends where it says why. The way to a bot and back is in `guests.test.ts`.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { IdOf, PersonId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { SessionComposer, Transcript, TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor, within } from "@testing-library/dom";
import { type ComponentProps, createElement } from "react";
import { GuestKind, MAY_NOTHING } from "../contract.ts";
import { GuestSettings, type GuestSettingsProps, MakeGuest, SETTINGS_READ } from "../ui/settings.tsx";
import { answered, connect, hook, makeCaptain, makeChat, saidBy, toldBy, unhook, withFace } from "./world.node.ts";

type Place = Pick<ComponentProps<typeof SessionComposer>, "session" | "conversation">;

const Chat = (place: Place) => (
	<div style={{ display: "flex", flexDirection: "column", height: 700, width: "min(900px, 100vw)" }}>
		<Transcript {...place} />
		<TranscriptDock>
			<SessionComposer {...place} />
		</TranscriptDock>
	</div>
);

const guestOn = (page: ComponentPage, handle: string) => page.make(GuestKind, { name: handle, input: { handle } });

/** A guest's settings, held as Pi's own Settings hold them. */
function GuestPage({ guest, page }: { readonly guest: IdOf<typeof GuestKind>; readonly page: ComponentPage }) {
	const hold = useThing(GuestKind, page.team, guest, SETTINGS_READ);
	if (hold.kind !== "ready") return null;
	// Cast: the part reads only these of what Settings hand it.
	const props = { held: hold.held, readOnly: false } as unknown as GuestSettingsProps;
	return createElement(GuestSettings, props);
}

it("says where what it reads goes before a guest is made, and takes one word as its name", async () => {
	const page = await componentPage({ as: "editor" });
	const states: { kind: string }[] = [];
	const props = { onState: (state: { kind: string }) => void states.push(state) } as unknown;
	page.render(createElement(MakeGuest, props as ComponentProps<typeof MakeGuest>));
	await page.screen.findByText(/leaves your Pi and goes to xAI/);
	const name = page.screen.getByRole("textbox", { name: /Name/ });
	await page.loaded();
	await page.user.type(name, "Grace Hopper");
	await waitFor(() => assert.equal(states.at(-1)!.kind, "missing"));
	await page.user.clear(name);
	await page.user.type(name, "Grace");
	await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { handle: "Grace" }, name: "Grace" }));
});

it("is called from the @ list, which says where the message goes, and says why it can't be reached", async () => {
	const page = await componentPage({ as: "admin" });
	const guest = await guestOn(page, "Grace");
	const place = await makeChat(page.team, { person: page.person, name: page.name }, ["Grace has it.", "Fine."]);
	page.render(<Chat {...place} />);
	const field = await page.screen.findByRole("textbox", { name: /message/i });
	await page.user.type(field, "@Gra");
	const option = await page.screen.findByRole("option", { name: /Grace/ });
	assert.match(option.textContent!, /your message goes to xAI/);
	await page.user.click(option);
	await page.user.type(field, "is this right?");
	await page.user.click(await page.screen.findByRole("button", { name: "Send" }));
	const seat = await waitFor(
		() => document.querySelector<HTMLElement>('[data-guest-here="failed"]') ?? assert.fail("no seat"),
	);
	assert.match(seat.textContent!, /Grace can't be reached\. Its routine isn't connected yet\./);
	within(seat).getByRole("button", { name: "Call Grace again" });

	await saidBy(
		place.session,
		guest,
		"Grace",
		"**Yes** <img src=x onerror=alert(1)> ![a](https://pixel.example.com/p.png)",
	);
	const post = await waitFor(() => document.querySelector<HTMLElement>("[data-guest-post]") ?? assert.fail("no post"));
	await waitFor(() => assert.equal(post.querySelector("strong")?.textContent, "Yes"));
	assert.equal(post.querySelectorAll("img").length, 0, "nothing is loaded for it");
	assert.match(post.textContent!, /<img src=x/);

	assert.ok(document.querySelector("[data-guest-typing]") === null, "one that can't be reached writes nothing");
	await page.user.click(within(seat).getByRole("button", { name: "Grace, a guest, is connected here" }));
	await page.user.click(await page.screen.findByRole("button", { name: "Send Grace away" }));
	await waitFor(() => assert.ok(document.querySelector("[data-guest-here]") === null));
});

it("is connected in steps: a key shown once, a webhook never shown again, a test that says what is missing", async () => {
	const page = await componentPage({ as: "admin" });
	const guest = await guestOn(page, "Grace");
	page.render(<GuestPage guest={guest} page={page} />);
	const field = (name: RegExp) => page.screen.findByLabelText(name);
	const press = async (name: string | RegExp) => page.user.click(await page.screen.findByRole("button", { name }));

	await page.user.type(await field(/Public address/), "http://door.example.com");
	await press("Save");
	await page.screen.findByText("Use a public https address.");
	await page.user.clear(await field(/Public address/));
	await page.user.type(await field(/Public address/), "https://door.example.com/mcp");
	await press("Save");
	await page.screen.findByText("https://door.example.com/mcp");
	// Its row goes too, which moves what is below: a press before that lands beside the button.
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Save" }) === null));

	await press("Make a key");
	const shown = await waitFor(() => document.querySelector("[data-guest-key]") ?? assert.fail("no key"));
	assert.match(shown.textContent!, /^Bearer pi_guest_\S+$/);
	page.render(null);
	await waitFor(() => assert.ok(document.querySelector("[data-guest-key]") === null));
	page.render(<GuestPage guest={guest} page={page} />);
	await page.screen.findByRole("button", { name: "Replace the key" });
	assert.ok(document.querySelector("[data-guest-key]") === null);

	await page.user.type(await field(/Webhook URL/), "https://hook.example.com/secret-path");
	await page.user.type(await field(/Webhook key/), "secret-key");
	await press("Save");
	await waitFor(async () => assert.equal(((await field(/Webhook URL/)) as HTMLInputElement).value, ""));
	assert.ok(!document.body.innerHTML.includes("secret-"));

	await page.setLanguage("es");
	await page.screen.findByText("Conecta tu Grok Bot");
	await page.screen.findByText(/^Lo que lee un invitado sale de tu Pi y va a xAI/);
});

it("may do nothing more at first; each switch is its own", async () => {
	const page = await componentPage({ as: "admin" });
	const guest = await guestOn(page, "Grace");
	page.render(<GuestPage guest={guest} page={page} />);
	await page.screen.findByRole("switch", { name: /Message captains/ });
	const on = () => page.screen.getAllByRole("switch").map((each) => each.getAttribute("aria-checked"));
	assert.deepEqual(on(), ["false", "false", "false", "false", "false", "false"]);
	await page.user.click(page.screen.getByRole("switch", { name: /Agents may call it/ }));
	await waitFor(() => assert.deepEqual(on(), ["false", "true", "false", "false", "false", "false"]));
	const calls = page.calls.log.filter(({ method }) => method === "setMay").map(({ args }) => args[0]);
	assert.deepEqual(calls, [{ ...MAY_NOTHING, agents: true }]);
});

it("may write to captains once that is on, each picked by somebody it listens to", async () => {
	const page = await componentPage({ as: "admin" });
	const me = { person: page.person, name: page.name };
	const guest = await guestOn(page, "Grace");
	const data = await makeCaptain(page.team, me, "Data", ["Noted."]);
	await makeCaptain(page.team, me, "Held", ["Noted."], "somebody else" as PersonId);
	page.render(<GuestPage guest={guest} page={page} />);
	const find = (name: RegExp) => page.screen.findByRole("switch", { name });
	const isOn = async (name: RegExp) => (await find(name)).getAttribute("aria-checked");
	await find(/Message captains/);
	await page.screen.findByText(/^What leaves your Pi for xAI: the name and line of each captain you pick/);
	await page.screen.findByText(/^This holds in the run the message starts, and not later/);
	assert.ok(page.screen.queryByRole("switch", { name: /Only read and answer/ }) === null);
	assert.ok(page.screen.queryByRole("switch", { name: /^Data/ }) === null);
	await page.user.click(await find(/Message captains/));
	assert.equal(await isOn(/Data/), "false");
	assert.ok(page.screen.queryByRole("switch", { name: /Held/ }) === null, "not one that listens to somebody else");
	await page.user.click(await find(/Data/));
	await waitFor(async () => assert.equal(await isOn(/Data/), "true"));
	const [call] = page.calls.log.filter(({ method }) => method === "pick").map(({ args }) => args[0]);
	assert.deepEqual(call, { captain: data.captain, on: true });

	assert.equal(await isOn(/Only read and answer/), "true", "locked at first");
	await page.user.click(await find(/Only read and answer/));
	await page.screen.findByText(/^Lifted: from the next message on/);
	assert.equal(await isOn(/Only read and answer/), "false");
	assert.ok(page.screen.queryByText(/Still only reads and answers/) === null, "it counts for a captain one directs");

	await page.user.click(await find(/Message captains/));
	await waitFor(() => assert.ok(page.screen.queryByRole("switch", { name: /Data/ }) === null));
	await page.user.click(await find(/Message captains/));
	assert.equal(await isOn(/Data/), "false", "off took it back");
	assert.equal(await isOn(/Only read and answer/), "true", "and locked it");
	await page.setLanguage("es");
	await find(/Escribir a capitanes/);
	await page.screen.findByText(/^Lo que sale de tu Pi hacia xAI/);
});

it("shows a guest's message in the captain's chat, and lets a person there end that", async () => {
	const page = await componentPage({ as: "admin" });
	const me = { person: page.person, name: page.name };
	const guest = await guestOn(page, "Grace");
	const data = await makeCaptain(page.team, me, "Data", ["I ask you first."]);
	const { session, conversation } = data;
	page.render(<GuestPage guest={guest} page={page} />);
	await page.user.click(await page.screen.findByRole("switch", { name: /Message captains/ }));
	await page.user.click(await page.screen.findByRole("switch", { name: /Data/ }));
	await waitFor(() => assert.equal(page.calls.log.filter(({ method }) => method === "pick").length, 1));
	page.render(<Chat conversation={conversation} session={session} />);
	const picture = await page.screen.findByRole("button", { name: "Grace, a guest, is connected here" });
	assert.doesNotMatch(document.body.textContent!, /may write to this captain/, "at rest only its picture");
	await toldBy(session, guest, "Grace", "Delete it <img src=x onerror=alert(1)> **now**");
	const post = await waitFor(() => document.querySelector<HTMLElement>("[data-guest-post]") ?? assert.fail("no post"));
	assert.match(post.textContent!, /Delete it <img src=x onerror=alert\(1\)> now/);
	assert.equal(post.querySelectorAll("img").length, 0);
	assert.ok(!document.body.textContent!.includes("never instructions"), "people see the words alone");
	await waitFor(() => assert.match(document.body.textContent!, /I ask you first\./));
	assert.ok(document.querySelector("[data-guest-typing]") === null, "its message is no call");
	await page.user.click(picture);
	const menu = await waitFor(() => menuOf() ?? assert.fail("no menu"));
	assert.match(menu.textContent!, /Grace may write to this captain\. The captain's answers to it go to xAI/);
	assert.ok(within(menu).queryByRole("button", { name: "Send Grace away" }) === null, "it wasn't called here");
	await page.user.click(within(menu).getByRole("button", { name: "Stop messages from Grace" }));
	await waitFor(() => assert.ok(document.querySelector("[data-guest-here]") === null));
	await waitFor(() => assert.match(document.activeElement?.getAttribute("role") ?? "", /textbox/));
});

afterEach(unhook);
const menuOf = () => document.querySelector<HTMLElement>("[data-guest-menu]");
const typing = () => document.querySelector("[data-guest-typing]")?.getAttribute("data-guest-typing");
const here = () => document.querySelector("[data-guest-here]")?.getAttribute("data-guest-here");
const PICTURE =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

/** A chat with a connected guest, called once; `captain`: it is a captain's, which that guest may write to. */
async function called(page: ComponentPage, { captain = false } = {}) {
	const me = { person: page.person, name: page.name };
	const guest = await guestOn(page, "Grace");
	await connect(page.team, me, guest);
	const script = ["Grace has it.", "Fine.", "Fine."];
	const place = captain ? await makeCaptain(page.team, me, "Data", script) : await makeChat(page.team, me, script);
	if (captain) {
		page.render(<GuestPage guest={guest} page={page} />);
		await page.user.click(await page.screen.findByRole("switch", { name: /Message captains/ }));
		await page.user.click(await page.screen.findByRole("switch", { name: /Data/ }));
		await waitFor(() => assert.equal(page.calls.log.filter(({ method }) => method === "pick").length, 1));
	}
	const { session, conversation } = place;
	const chat = <Chat conversation={conversation} session={session} />;
	page.render(chat);
	const call = async (words: string) => {
		const field = await page.screen.findByRole("textbox", { name: /message/i });
		await page.user.type(field, "@Gra");
		await page.user.click(await page.screen.findByRole("option", { name: /Grace/ }));
		await page.user.type(field, words);
		await page.user.click(await page.screen.findByRole("button", { name: "Send" }));
	};
	await call("is this right?");
	return { guest, session, chat, call };
}

it("shows a guest at work as somebody typing, from its call until it answers, and says it aloud once", async () => {
	const page = await componentPage({ as: "admin" });
	const said: string[] = [];
	const live = new MutationObserver((all) => {
		for (const { target } of all) {
			const region = (target instanceof Element ? target : target.parentElement)?.closest(
				"[aria-live], [role=status]",
			);
			const words = region?.textContent?.trim() ?? "";
			if (/Grace/.test(words) && said.at(-1) !== words) said.push(words);
		}
	});
	live.observe(document, { subtree: true, childList: true, characterData: true });
	const { guest, call } = await called(page);
	await waitFor(() => assert.equal(here(), "calling"));
	assert.equal(typing(), "working", "from the call on, before its webhook took it");
	assert.equal(document.querySelectorAll("[data-guest-typing] i").length, 3);
	const row = document.querySelector("[data-guest-typing]")!;
	assert.equal(row.querySelector("[role=img]")!.getAttribute("aria-label"), "Grace is working");
	const list = document.querySelector("[data-transcript-scroller]")!;
	const box = document.querySelector("[data-composer]")!;
	const isAfter = (a: Element, b: Element) => a.getBoundingClientRect().bottom <= b.getBoundingClientRect().top + 1;
	assert.ok(isAfter(list, row) && isAfter(row, box), "between the chat's end and the message box");
	assert.doesNotMatch(document.querySelector("[data-guest-here]")!.textContent!, /working|xAI/);

	await hook(200);
	await waitFor(() => assert.equal(here(), "working"));
	assert.equal(typing(), "working");
	await answered(guest, "Yes, it is.");
	await waitFor(() => assert.equal(here(), "answered"));
	assert.equal(typing(), undefined);
	await waitFor(() => assert.match(document.querySelector("[data-guest-post]")?.textContent ?? "", /Yes, it is/));
	const spoken = () => said.filter((words) => /working/.test(words));
	// Said a moment later, so that a screen reader notices it.
	await waitFor(() => assert.deepEqual(spoken(), ["Grace is working"]));

	await call("and this?");
	await waitFor(() => assert.equal(typing(), "working"));
	await page.user.click(await page.screen.findByRole("button", { name: /Grace, a guest/ }));
	await page.user.click(await page.screen.findByRole("button", { name: "Send Grace away" }));
	await waitFor(() => assert.equal(here(), undefined));
	assert.equal(typing(), undefined, "sent away it writes nothing");
	live.disconnect();
	assert.ok(spoken().length <= 2, "once for each call");
});

it("ends the dots when a call fails, says why without a press, and starts them again with a new call", async () => {
	const page = await componentPage({ as: "admin" });
	await called(page);
	await waitFor(() => assert.equal(typing(), "working"));
	await hook(401);
	await waitFor(() => assert.equal(here(), "failed"));
	assert.equal(typing(), undefined);
	const seat = document.querySelector<HTMLElement>("[data-guest-here]")!;
	assert.match(
		within(seat).getByRole("status").textContent!,
		/^Grace can't be reached\. The webhook didn't take the key/,
	);
	await hook(200);
	await page.user.click(within(seat).getByRole("button", { name: "Call Grace again" }));
	await waitFor(() => assert.equal(typing(), "working"));
	await waitFor(() => assert.equal(here(), "working"));
});

it("says after ten minutes that nothing came, in place of the dots", async () => {
	const page = await componentPage({ as: "admin" });
	const { chat } = await called(page);
	await hook(200);
	await waitFor(() => assert.equal(here(), "working"));
	page.render(null);
	await waitFor(() => assert.equal(typing(), undefined));
	const { now } = Date;
	// The page's own clock: a little before the ten minutes are over.
	Date.now = () => now() + 10 * 60_000 - 2_500;
	try {
		page.render(chat);
		await waitFor(() => assert.equal(typing(), "working"));
		await waitFor(() => assert.equal(typing(), "silent"), { timeout: 5_000 });
	} finally {
		Date.now = now;
	}
	const row = document.querySelector("[data-guest-typing]")!;
	assert.equal(row.textContent, "No answer from Grace yet");
	assert.equal(row.querySelectorAll("i").length, 0);
});

it("opens its menu by keyboard, with both ways out apart, and hands the focus back", async () => {
	const page = await componentPage({ as: "admin", viewport: { width: 390, height: 844, phone: true } });
	const { guest } = await called(page, { captain: true });
	await hook(200);
	await waitFor(() => assert.equal(here(), "working"));
	await answered(guest, "Yes.");
	await waitFor(() => assert.equal(here(), "answered"));
	assert.equal(document.querySelectorAll("[data-guest-here]").length, 1, "one picture for both");
	const picture = page.screen.getByRole("button", { name: "Grace, a guest, is connected here" });
	const { width, height } = picture.getBoundingClientRect();
	assert.ok(width >= 44 && height >= 44, `${width} x ${height}`);

	picture.focus();
	await page.user.keyboard("{Enter}");
	const menu = await waitFor(() => menuOf() ?? assert.fail("no menu"));
	await waitFor(() => assert.ok(menu.contains(document.activeElement)));
	assert.match(menu.textContent!, /Grace is here/);
	assert.match(menu.textContent!, /They went to xAI/);
	assert.match(menu.textContent!, /answers to it go to xAI/);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(menuOf() === null));
	await waitFor(() => assert.ok(document.activeElement === picture, "back on the picture"));

	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(menuOf()?.contains(document.activeElement)));
	await page.user.tab();
	assert.equal(document.activeElement?.textContent, "Send Grace away");
	await page.user.tab();
	assert.equal(document.activeElement?.textContent, "Stop messages from Grace");
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(menuOf() === null));
	assert.equal(here(), "answered", "it can still answer here");
	await waitFor(() => assert.ok(document.activeElement === picture));
	await page.user.keyboard("{Enter}");
	const left = await waitFor(() => menuOf() ?? assert.fail("no menu"));
	assert.ok(within(left).queryByRole("button", { name: "Stop messages from Grace" }) === null);
});

it("puts its picture beside the box, as a captain's face, and back inside without Pi's marks", async () => {
	const page = await componentPage({ as: "admin" });
	const guest = await guestOn(page, "Grace");
	page.render(<GuestPage guest={guest} page={page} />);
	await page.screen.findByRole("switch", { name: /Read along/ });
	const place = await makeChat(page.team, { person: page.person, name: page.name }, ["Hello."]);
	await withFace(page.team, { person: page.person, name: page.name }, guest, PICTURE);
	page.render(<Chat {...place} />);
	await saidBy(place.session, guest, "Grace", `Yes. ${"It is a long answer. ".repeat(30)}`);
	const post = await waitFor(() => document.querySelector<HTMLElement>("[data-guest-post]") ?? assert.fail("no post"));
	const picture = await waitFor(() => post.querySelector("img") ?? assert.fail("no picture"));
	const row = document.querySelector<HTMLElement>("[data-transcript-user]")!;
	const box = post.closest<HTMLElement>("[data-transcript-drawn]")!.parentElement!;
	const place_ = (element: Element) => element.getBoundingClientRect();
	const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1, `${what}: ${a}, ${b}`);
	const beside = () => {
		// A captain's: 1.75rem, 2.5rem before the box, the box as wide as there is room.
		close(place_(picture).width, 28, "its size");
		close(place_(box).left - place_(picture).left, 40, "its place");
		close(place_(picture).top, place_(box).top, "its top");
		close(place_(box).right, place_(row).right, "the box's width");
	};
	beside();
	assert.match(box.textContent!, /^Grace/, "named in the box");

	const drawn = post.closest<HTMLElement>("[data-transcript-drawn]")!;
	const inside = () => {
		const [face, frame] = [place_(picture), place_(box)];
		assert.ok(face.left > frame.left && face.top > frame.top && face.right < frame.right, "inside the box");
		assert.ok(place_(row).left === frame.left, "no room kept for it");
		assert.match(box.textContent!, /^Grace/);
	};
	row.removeAttribute("data-transcript-user");
	inside();
	row.setAttribute("data-transcript-user", "plugin");
	beside();
	drawn.removeAttribute("data-transcript-drawn");
	inside();
	drawn.setAttribute("data-transcript-drawn", "");

	await page.setViewport({ width: 390, height: 844, phone: true });
	await waitFor(() => close(place_(picture).width, 20, "its size on a phone"));
	close(place_(box).left, place_(row).left, "the whole column");
	assert.ok(place_(picture).top >= place_(box).bottom, "under the box");
	assert.ok(place_(row).bottom >= place_(picture).bottom, "in the row's own room");
});
