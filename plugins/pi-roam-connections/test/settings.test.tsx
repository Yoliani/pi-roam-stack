// The connections page, opened in two windows of one person, here twice on one page.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT, withTicks } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import { BEARER } from "../added.ts";
import { ConnectionsKind, Mine } from "../contract.ts";
import type { ServiceId } from "../services.ts";
import { ConnectionsSettings, PersonalSettings } from "../web/settings.tsx";

const FILE = JSON.stringify({ installed: { client_id: "a.apps.googleusercontent.com", client_secret: "s" } });

function paste(field: HTMLElement, text: string) {
	const clipboardData = new DataTransfer();
	clipboardData.setData("text", text);
	field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
}

/** The pages Connect opened, none of them real. */
let opened: { closed: boolean; opener: unknown; location: { href: string }; close(): void }[];
const realOpen = window.open;
beforeEach(() => {
	opened = [];
});
afterEach(() => {
	window.open = realOpen;
});

async function windows() {
	const page = await componentPage({ as: "editor" });
	const open = () => {
		const tab = {
			closed: false,
			opener: null,
			location: { href: "" },
			close() {
				this.closed = true;
			},
		};
		opened.push(tab);
		return tab;
	};
	window.open = open as unknown as typeof window.open;
	const thing = await page.make(ConnectionsKind, { name: "Connections" });
	const Window = ({ name }: { readonly name: string }) => {
		const hold = useHeld(ConnectionsKind.contract, { workspace: page.team, thing }, []);
		const props =
			hold.kind === "ready" ? { held: hold.held, readOnly: false, thing, workspace: page.team } : undefined;
		return (
			<section aria-label={name}>
				{props ? (
					<ConnectionsSettings {...(props as unknown as Parameters<typeof ConnectionsSettings>[0])} />
				) : null}
			</section>
		);
	};
	const show = (one: boolean) =>
		page.render(
			<>
				{one ? <Window key="first" name="first" /> : null}
				<Window key="second" name="second" />
			</>,
		);
	show(true);
	const first = within(await page.screen.findByRole("region", { name: "first" }));
	const second = within(await page.screen.findByRole("region", { name: "second" }));
	await second.findByRole("button", { name: "Connect Gmail" });
	return { page: Object.assign(page, { thing }), first, second, close: () => show(false) };
}

it("offers what a pack brings on the first page, and asks for an address of one's own at once", async () => {
	const { first, page } = await windows();
	const connect = await first.findByRole("button", { name: "Connect gSales" });
	first.getByText("Customers, offers, invoices");
	first.getByRole("button", { name: "Connect LinkedIn" });
	first.getByRole("button", { name: "Connect X" });
	await page.user.click(connect);
	await first.findByRole("textbox", { name: "Address of your gSales" });
});

it("shows a person's own accounts and the place's on one page, whichever entry of the place it is opened on", async () => {
	const { first, page } = await windows();
	const added = (title: string) => ({
		service: `added-${title.toLowerCase()}` as ServiceId,
		title,
		url: `https://${title.toLowerCase()}.invalid/mcp`,
		from: "",
		signIn: "none" as const,
		header: BEARER,
	});
	await page.host.root(async (ctx) => (await ctx.get(Mine, {})).add(added("Diary"), ctx), BACKGROUND_CONTEXT);
	const row = (name: string) => first.findByRole("button", { name: new RegExp(`^${name}`) });
	await row("Diary");
	const only = first.getByRole("region", { name: "Only for you" });
	within(only).getByRole("button", { name: /^Diary/ });
	assert.ok(first.queryByRole("region", { name: "Shared with the team" }) === null);
	const place = { workspace: page.team, thing: page.thing };
	await page.host.root(async (ctx) => {
		const held = withTicks(await ctx.get(ConnectionsKind.contract, place), "edit")!;
		return held.add(added("Wiki"), ctx);
	}, BACKGROUND_CONTEXT);
	await row("Wiki");
	within(first.getByRole("region", { name: "Shared with the team" })).getByRole("button", { name: /^Wiki/ });
	first.getByRole("button", { name: "Connect Gmail" });

	page.render(
		<PersonalSettings {...({ workspace: page.team } as unknown as Parameters<typeof PersonalSettings>[0])} />,
	);
	const { screen, user } = page;
	await screen.findByRole("button", { name: /^Diary/ });
	await user.click(await screen.findByRole("button", { name: /^Wiki/ }));
	await screen.findByRole("region", { name: "Shared accounts" });
	await user.click(screen.getByRole("button", { name: "Back" }));
	await user.click(await screen.findByRole("button", { name: /^Diary/ }));
	await screen.findByRole("region", { name: "Your accounts" });
});

/** From the first page to Google's sign-in, for the person alone. */
async function toGoogle({ page, first }: Pick<Awaited<ReturnType<typeof windows>>, "page" | "first">) {
	await page.user.click(first.getByRole("button", { name: "Connect Gmail" }));
	await first.findByText("Connect a Gmail account");
	assert.equal(first.getByRole("radio", { name: /Only me/ }).getAttribute("aria-checked"), "true");
	await page.user.click(first.getByRole("button", { name: "Continue to Google" }));
}

it("opens Google's page once the client's file is there, and only that window follows the sign-in", async () => {
	const { first, page, second } = await windows();
	await toGoogle({ page, first });
	const sheet = within(await page.screen.findByRole("dialog"));
	const go = sheet.getByRole("button", { name: "Continue to Google" }) as HTMLButtonElement;
	const field = () => sheet.getByRole("textbox");
	paste(field(), JSON.stringify({ web: {} }));
	await sheet.findByText(/is for a website/);
	assert.equal(go.disabled, true);
	paste(field(), FILE);
	await sheet.findByText("Client file read");
	assert.ok(sheet.queryByText(/is for a website/) === null);
	assert.equal(opened.length, 0, "nothing opens before the press");
	await page.user.click(go);

	await waitFor(() => assert.match(opened[0]?.location.href ?? "", /^https:\/\/accounts\.google\.com\//));
	assert.equal(opened.length, 1);
	await first.findByText(/Go on in the Google window/);
	assert.ok(second.queryByText(/Go on in/) === null, "the other window doesn't take it up");
	second.getByRole("button", { name: "Connect Gmail" });
	await page.user.click(first.getByRole("button", { name: "Cancel" }));
	await first.findByRole("button", { name: "Continue to Google" });
	assert.ok(first.queryByRole("alert") === null, "cancelling isn't an error");
});

it("says why a sign-in didn't work, and clears it with the next try", async () => {
	const { first, page } = await windows();
	const connect = async () => {
		const field = await page.screen.findByRole("textbox", { name: "or paste its contents" });
		paste(field, FILE);
		await page.user.click(await page.screen.findByRole("button", { name: "Continue to Google" }));
		await first.findByRole("button", { name: "Page didn't load at the end?" });
	};
	await toGoogle({ page, first });
	await connect();
	await page.user.click(first.getByRole("button", { name: "Page didn't load at the end?" }));
	await page.user.type(first.getByRole("textbox"), "https://example.com/");
	await page.user.click(first.getByRole("button", { name: "Continue" }));
	await first.findByText("That wasn't the address of the last page.");
	await page.user.click(first.getByRole("button", { name: "Try again" }));
	await connect();
	assert.ok(first.queryByText("That wasn't the address of the last page.") === null);
	await page.user.click(first.getByRole("button", { name: "Cancel" }));
});

it("goes on after the window that started it is closed, and tells the one still open how it ended", async () => {
	sessionStorage.clear();
	const { close, first, page, second } = await windows();
	await toGoogle({ page, first });
	paste(await page.screen.findByRole("textbox", { name: "or paste its contents" }), FILE);
	await page.user.click(await page.screen.findByRole("button", { name: "Continue to Google" }));
	await waitFor(() => assert.match(opened[0]?.location.href ?? "", /^https:\/\/accounts\.google\.com\//));
	const { searchParams } = new URL(opened[0]!.location.href);
	close();
	await waitFor(() => assert.ok(page.screen.queryByRole("region", { name: "first" }) === null));
	assert.equal(opened[0]!.closed, false, "the page at Google stays");
	const back = new URL(searchParams.get("redirect_uri")!);
	back.search = new URLSearchParams({ error: "access_denied", state: searchParams.get("state")! }).toString();
	await fetch(back, { mode: "no-cors" });
	await second.findByText("Gmail isn't connected. You didn't allow it on that page.");
	await page.user.click(second.getByRole("button", { name: "Try again" }));
	await second.findByText("Connect a Gmail account");
	second.getByText("You didn't allow it on that page.");
});
