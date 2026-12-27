// Adding a service: what a person sees before they connect it.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type Added, BEARER, type Found, type Offer, type PackService } from "../added.ts";
import { AddPage, useLook } from "../web/add.tsx";
import { ConnectPage } from "../web/connect.tsx";
import type { Manage } from "../web/places.ts";
import type { Connecting } from "../web/use-connect.ts";

const URL_ = "https://key.example.com/mcp";
const FOUND: Found = {
	name: "<b>Gmail</b>",
	about: "![x](https://tracker.example/p.png)",
	domain: "nice.example",
	url: URL_,
	header: BEARER,
	keyed: true,
};
const offer = (more: Partial<Offer["added"]> = {}, unfit: Offer["unfit"] = ""): Offer => ({
	added: {
		service: "added-1",
		title: FOUND.name,
		url: URL_,
		from: FOUND.domain,
		signIn: "key",
		header: BEARER,
		...more,
	},
	unfit,
});

async function pages(answers: { found?: Found[]; offer?: Offer; services?: PackService[] }) {
	const page = await componentPage({ as: "editor" });
	const started: unknown[][] = [];
	const searched: string[] = [];
	const looked: unknown[] = [];
	const { services = [] } = answers;
	const manage = {
		search: async ({ words }: { words: string }) => {
			searched.push(words);
			if (!answers.found) throw new Error("down");
			return answers.found;
		},
		look: async (asked: unknown) => {
			looked.push(asked);
			return answers.offer;
		},
	} as unknown as Manage;
	const connecting = { now: undefined, problem: undefined, services } as unknown as Connecting;
	const Shown = () => {
		const [words, setWords] = useState("");
		const [added, setAdded] = useState<Added>();
		const looking = useLook(manage, setAdded);
		if (added)
			return (
				<ConnectPage
					added={added}
					connecting={connecting}
					onBack={() => {}}
					another={false}
					mine={[]}
					onConnect={({ at, client, key }) => void started.push([at.kind, client ?? key])}
					onSetup={() => {}}
					places={[]}
					service={added.service}
					start={undefined}
				/>
			);
		return (
			<AddPage
				looking={looking}
				manage={manage}
				onBack={() => {}}
				onConnect={() => {}}
				onWords={setWords}
				services={services}
				words={words}
			/>
		);
	};
	page.render(<Shown />);
	return { screen: page.screen, user: page.user, looked, started, searched };
}

it("shows the server's real address and where the entry comes from, then hands the key on", async () => {
	const { screen, searched, started, user } = await pages({
		found: [FOUND, { ...FOUND, name: "Only an API", domain: "api.example", url: "" }],
		offer: offer(),
	});
	await user.type(await screen.findByPlaceholderText("Find a service, such as Notion"), "mail");
	const connect = await screen.findByRole("button", { name: "Connect <b>Gmail</b>" });
	assert.deepEqual(searched, ["mail"], "not at every letter");
	screen.getByText("key.example.com");
	screen.getByText("Only an API");
	assert.ok(screen.queryByRole("button", { name: /Only an API/ }) === null);
	assert.ok(document.querySelector('img[src*="tracker"]') === null);
	await user.click(connect);
	await screen.findByText("integrations.sh, as nice.example");
	screen.getByText("key.example.com");
	assert.equal(screen.getByRole("radio", { name: /Only me/ }).getAttribute("aria-checked"), "true");
	const go = screen.getByRole("button", { name: "Connect" }) as HTMLButtonElement;
	assert.equal(go.disabled, true, "not without the key");
	const field = screen.getByLabelText("Key") as HTMLInputElement;
	assert.equal(field.type, "password");
	await user.type(field, "test-key");
	assert.deepEqual(started, [], "nothing before the press");
	await user.click(go);
	await waitFor(() => assert.deepEqual(started, [["mine", "test-key"]]));
	assert.equal(field.value, "");
	await user.click(screen.getByRole("radio", { name: /Share with the team/ }));
	assert.equal(go.disabled, true, "no place to share it with");
});

it("says why a service can't be added, and when the directory is down", async () => {
	const { screen, user } = await pages({ offer: offer({ from: "" }, "ownApp") });
	await user.type(await screen.findByPlaceholderText("Find a service, such as Notion"), "mail");
	await screen.findByText(/directory can't be reached/);
	await user.click(screen.getByRole("button", { name: "Add by address" }));
	await user.type(screen.getByRole("textbox", { name: "Address of the MCP server" }), "key.example.com");
	await user.click(screen.getByRole("button", { name: "Continue" }));
	await screen.findByText(/only lets registered apps in/);
});

it("asks for the address of a service of one's own, and for a yes to a private one", async () => {
	const url = "https://192.168.1.20/api";
	const { looked, screen, started, user } = await pages({
		offer: offer({ title: "Books", url, from: "", pack: "books", near: true }),
		services: [{ pack: "books", mcp: false, title: "Books", url: "", onlyReads: true, notes: [] }],
	});
	await user.click(await screen.findByRole("button", { name: "Connect Books" }));
	await user.type(screen.getByRole("textbox", { name: "Address of your Books" }), "192.168.1.20");
	await user.click(screen.getByRole("button", { name: "Continue" }));
	await screen.findByText("Connector pack books");
	assert.deepEqual(looked, [{ url: "192.168.1.20", pack: "books" }]);
	screen.getByText(/Pi only reads with it/);
	await user.type(screen.getByLabelText("Key"), "test-key");
	const go = screen.getByRole("button", { name: "Connect" }) as HTMLButtonElement;
	assert.equal(go.disabled, true, "not before the person said it is theirs");
	await user.click(screen.getByRole("checkbox", { name: /192\.168\.1\.20 is in my own network/ }));
	await user.click(go);
	await waitFor(() => assert.deepEqual(started, [["mine", "test-key"]]));
});

it("says how to register an app of one's own, with the address to enter there", async () => {
	const url = "https://own.example.com/mcp";
	const app = {
		console: "https://own.example.com/apps",
		steps: [{ en: "Create an app of the type Native App" }],
		secret: "none" as const,
	};
	const { screen, started, user } = await pages({
		offer: offer({ title: "Own", url, from: "", signIn: "app" }),
		services: [{ pack: "own", mcp: true, title: "Own", url, onlyReads: false, notes: [{ en: "Costs money" }], app }],
	});
	await user.click(await screen.findByRole("button", { name: "Connect Own" }));
	await screen.findByText("Create an app of the type Native App");
	screen.getByText("Costs money");
	screen.getByText("http://127.0.0.1:21837/callback");
	assert.equal(screen.getByRole("link", { name: /Open Own's page for apps/ }).getAttribute("href"), app.console);
	assert.ok(screen.queryByLabelText("Client secret") === null, "none where the service gives none");
	const go = screen.getByRole("button", { name: "Continue to Own" }) as HTMLButtonElement;
	assert.equal(go.disabled, true, "not without the app");
	await user.type(screen.getByLabelText("Client ID"), " my-app ");
	await user.click(go);
	await waitFor(() => assert.deepEqual(started, [["mine", JSON.stringify({ id: "my-app", secret: "" })]]));
});
