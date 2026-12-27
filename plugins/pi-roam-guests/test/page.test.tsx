// A guest on the page: made, set up and called as a person does it, over a real server. No bot is connected, so a call
// ends where it says why. The way to a bot and back is in `guests.test.ts`.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { IdOf } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { SessionComposer, Transcript, TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor, within } from "@testing-library/dom";
import { type ComponentProps, createElement } from "react";
import { GuestKind, MAY_NOTHING } from "../contract.ts";
import { GuestSettings, type GuestSettingsProps, MakeGuest, SETTINGS_READ } from "../ui/settings.tsx";
import { makeChat, saidBy } from "./world.node.ts";

type Place = Pick<ComponentProps<typeof SessionComposer>, "session" | "conversation">;

const Chat = (place: Place) => (
	<div style={{ display: "flex", flexDirection: "column", height: 700, width: 900 }}>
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
		() => document.querySelector<HTMLElement>('[data-guest-seat="failed"]') ?? assert.fail("no seat"),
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

	await page.user.click(within(seat).getByRole("button", { name: "Send Grace away" }));
	await waitFor(() => assert.ok(document.querySelector("[data-guest-seat]") === null));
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
	await page.screen.findByRole("switch", { name: /Read along/ });
	const on = () => page.screen.getAllByRole("switch").map((each) => each.getAttribute("aria-checked"));
	assert.deepEqual(on(), ["false", "false", "false", "false", "false"]);
	await page.user.click(page.screen.getByRole("switch", { name: /Agents may call it/ }));
	await waitFor(() => assert.deepEqual(on(), ["false", "true", "false", "false", "false"]));
	const calls = page.calls.log.filter(({ method }) => method === "setMay").map(({ args }) => args[0]);
	assert.deepEqual(calls, [{ ...MAY_NOTHING, agents: true }]);
});
