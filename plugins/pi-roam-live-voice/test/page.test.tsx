// The controls beside Send, the call window and the settings in a page of a real browser, on a real session's worker:
// what a person may do and which settings count is the worker's word. A call's own events are played at the page's edge
// (`playCalls`): no test may reach a provider, and a real call hangs up after a minute at the earliest. The last
// dictation goes to the worker itself. The microphone is a silent track the browser makes.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry, useThing } from "@earendil-works/pi-roam/v1/web";
import { ComposerParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import type { ComponentProps } from "react";
import { VoiceChannel, type VoiceEvent, type VoiceInput, VoiceSettingsKind } from "../contract.ts";
import { VoiceSettingsPage } from "../settings/page.tsx";
import { defaultVoiceSettings, type VoiceSettings } from "../settings.ts";
import { clock } from "../ui/call-window.tsx";
import { makeSession } from "./session.node.ts";

/** The worker's side of the calls `page` makes from now on, played by the test; the rest of a channel stays its own. */
function playCalls({ host }: ComponentPage) {
	const started: string[] = [];
	const inputs: VoiceInput[] = [];
	let listener: ((event: { value: VoiceEvent; at: number }) => void) | undefined;
	const played: Record<string | symbol, unknown> = {
		start: async ({ mode }: { mode: string }) => {
			started.push(mode);
			return null;
		},
		input: async (value: VoiceInput) => {
			inputs.push(value);
			return null;
		},
		stop: async () => {
			started.push("stop");
			return null;
		},
		output: {
			on: async (told: typeof listener) => {
				listener = told;
				return { stop() {} };
			},
		},
	};
	const hold = host.hold.bind(host);
	Object.assign(host, {
		hold: (...args: Parameters<typeof hold>) => {
			const channel = hold(...args);
			if (args[0].name !== VoiceChannel.name) return channel;
			return new Proxy(channel, {
				// What the person was not given stays missing.
				get: (target, member) => {
					const own: unknown = Reflect.get(target, member, target);
					return own === undefined ? own : (played[member] ?? own);
				},
			});
		},
	});
	const tell = (value: VoiceEvent) => {
		assert.ok(listener, "the page listens before it starts");
		listener({ value, at: Date.now() });
	};
	return { started, inputs, tell };
}

/** The microphone: a silent track of the browser's, or one the person refused. Answers the tracks handed out. */
function microphone(allowed = true) {
	const tracks: MediaStreamTrack[] = [];
	navigator.mediaDevices.getUserMedia = async () => {
		if (!allowed) throw new Error("Permission denied");
		const { stream } = new AudioContext().createMediaStreamDestination();
		tracks.push(...stream.getAudioTracks());
		return stream;
	};
	return tracks;
}

/** The message box: every plugin's part beside Send. */
function Box(props: { session: SessionId; conversation: ConversationKey; inserted: string[] }) {
	const { session, conversation, inserted } = props;
	const parts = useRegistry(ComposerParts);
	const own = {
		where: { workspace: session, session, conversation },
		insert: (value: string | readonly unknown[]) => void inserted.push(String(value)),
		focus: () => {},
	};
	return [...(parts?.values() ?? [])].map(({ value }) =>
		value.slot === "controls" ? <value.component key={value.part} {...own} /> : null,
	);
}

type SettingsPlace = Pick<ComponentProps<typeof VoiceSettingsPage>, "workspace" | "thing">;

function Settings({ workspace, thing, readOnly = false }: SettingsPlace & { readOnly?: boolean }) {
	const hold = useThing(VoiceSettingsKind, workspace, thing, []);
	return hold.kind === "ready" ? (
		<VoiceSettingsPage
			{...({ held: hold.held, workspace, thing, readOnly } as ComponentProps<typeof VoiceSettingsPage>)}
		/>
	) : null;
}

/** The owner's page, and the settings every Pi starts with. */
async function open() {
	const page = await componentPage({
		as: "owner",
		builtIns: ["things", "transcript", "mentions", "preferences", "auth"],
	});
	const row = (await page.things.placesIn(page.pi)).find(({ kind }) => kind === VoiceSettingsKind.name);
	assert.ok(row, "the seeded settings");
	const place = { workspace: page.pi, thing: row.thing } as SettingsPlace;
	const { settings, setSettings } = await page.host.get(VoiceSettingsKind.contract, place, context);
	assert.ok(settings && setSettings, "the owner may change them");
	const button = (name: string | RegExp) => page.screen.findByRole("button", { name });
	return {
		page,
		place,
		settings,
		save: (change: Partial<VoiceSettings>) => setSettings({ ...defaultVoiceSettings, ...change }, context),
		button,
		gone: (name: string) =>
			waitFor(() => assert.ok(page.screen.queryByRole("button", { name }) === null, `${name} is gone`)),
		press: async (name: string | RegExp) => page.user.click(await button(name)),
	};
}

/** The message box of a new session's main conversation. Grok's sound goes through Pi, so no WebRTC is needed. */
async function box() {
	const at = await open();
	const { page } = at;
	await at.save({ provider: "grok", dictationMode: "toggle" });
	const { session, conversation } = await makeSession(page.team, "Shop chat", page.person, page.name);
	const inserted: string[] = [];
	const show = () => page.render(<Box conversation={conversation} inserted={inserted} session={session} />);
	return { ...at, session, inserted, show };
}

it("dictates into the message box without sending", async () => {
	const { page, show, press, button, inserted } = await box();
	const { started, inputs, tell } = playCalls(page);
	const tracks = microphone();
	show();
	await press("Dictate");
	await waitFor(() => assert.deepEqual(started, ["dictation"]));
	tell({ type: "ready" });
	tell({ type: "preview", text: "Fix the" });
	await page.screen.findByText("Fix the");
	await press("Finish");
	await waitFor(() => assert.ok(inputs.some(({ type }) => type === "finish")));
	assert.equal(tracks[0]?.readyState, "ended", "the microphone is let go at once");
	tell({ type: "final", text: " Fix the cart. " });
	await button("Dictate");
	assert.deepEqual(inserted, ["Fix the cart."]);
});

it("keeps what was heard when dictation fails, and says why", async () => {
	const { page, show, press, inserted } = await box();
	const { started, tell } = playCalls(page);
	microphone();
	show();
	await press("Dictate");
	await waitFor(() => assert.deepEqual(started, ["dictation"]));
	tell({ type: "ready" });
	tell({ type: "error", message: "The provider went away.", partial: "Fix" });
	await page.screen.findByText("The provider went away.");
	assert.deepEqual(inserted, ["Fix"]);
});

it("says that the microphone was refused, and starts nothing", async () => {
	const { page, show, press, button } = await box();
	const { started } = playCalls(page);
	microphone(false);
	show();
	await press("Voice call");
	await page.screen.findByText("Permission denied");
	assert.deepEqual(started, []);
	await press("Dismiss");
	await button("Voice call");
});

it("shows a call's chat, time and state, mutes it and hangs up", async () => {
	const { page, show, press, button, gone } = await box();
	const { started, inputs, tell } = playCalls(page);
	const tracks = microphone();
	show();
	await press("Voice call");
	await gone("Voice call");
	await waitFor(() => assert.deepEqual(started, ["call"]));
	await button("Shop chat");
	assert.ok(page.screen.queryByRole("timer") === null, "no time before it is connected");
	await page.screen.findByText("Connecting");
	tell({ type: "notice", message: "No summary." });
	await page.screen.findByText("No summary.");
	await page.screen.findByText("Connecting");
	assert.equal(tracks[0]?.enabled, false, "silent until connected");
	tell({ type: "ready" });
	await page.screen.findByText("Listening");
	assert.match((await page.screen.findByRole("timer")).textContent ?? "", /^0:0\d$/);
	assert.equal(tracks[0]?.enabled, true);
	assert.ok(page.screen.queryByText("No summary."), "a notice stands beside the state, not in its place");
	tell({ type: "stage", stage: "reconnecting" });
	await page.screen.findByText("Reconnecting");
	assert.ok(page.screen.queryByText("Listening") === null, "never live while it is not");
	tell({ type: "stage", stage: "connected" });
	await page.screen.findByText("Listening");
	tell({ type: "notice", message: "" });
	tell({ type: "tasks", pending: 2 });
	await page.screen.findByText("Pi is working on 2 requests");
	await press("Mute");
	await page.screen.findByText("Mic muted");
	assert.equal(tracks[0]?.enabled, false);
	await waitFor(() => assert.ok(inputs.some((input) => input.type === "mute" && input.muted)));
	await press("End call");
	await button("Voice call");
	assert.equal(tracks[0]?.readyState, "ended");
	await waitFor(() => assert.deepEqual(started, ["call", "stop"]));
});

it("warns before it hangs up by itself, lets the caller stay, and says why it ended", async () => {
	const { page, show, press, button, gone } = await box();
	const { started, inputs, tell } = playCalls(page);
	const tracks = microphone();
	show();
	await press("Voice call");
	await waitFor(() => assert.deepEqual(started, ["call"]));
	tell({ type: "ready" });
	await page.screen.findByText("Listening");
	tell({ type: "idle", seconds: 30 });
	await page.screen.findByText(/Nobody is speaking\. Hanging up in (30|29) s/);
	await press("Stay on the call");
	await waitFor(() => assert.ok(inputs.some(({ type }) => type === "stay")));
	tell({ type: "idle", seconds: 0 });
	await gone("Stay on the call");
	tell({ type: "ended", idle: true });
	await page.screen.findByText("The call ended because nobody was speaking.");
	assert.equal(tracks[0]?.readyState, "ended");
	await press("Dismiss");
	await button("Voice call");
});

it("says that a page from before the plugin must be loaded again, and offers it", async () => {
	const { page, show, press, gone } = await box();
	const { started } = playCalls(page);
	const tracks = microphone();
	// The harness switches policies off (test/old-page.browser.ts has a real one): the engines' own words.
	const { addModule } = Worklet.prototype;
	const refuse = (message: string, name: string) => {
		Worklet.prototype.addModule = () => Promise.reject(new DOMException(message, name));
	};
	try {
		show();
		refuse("Not allowed by CSP", "SecurityError");
		await press("Voice call");
		await page.screen.findByText(/opened before Live Voice was installed/);
		await page.screen.findByRole("button", { name: "Reload the page" });
		assert.equal(tracks[0]?.readyState, "ended");
		await press("Dismiss");
		await gone("Reload the page");
		refuse("Unable to load a worklet's module.", "AbortError");
		await press("Dictate");
		await page.screen.findByRole("button", { name: "Reload the page" });
		refuse("Out of memory", "OperationError");
		await press("Dictate");
		await page.screen.findByText("Out of memory");
		await gone("Reload the page");
		assert.deepEqual(started, [], "nothing was started");
	} finally {
		Worklet.prototype.addModule = addModule;
	}
});

it("offers nothing while the settings may not be used", async () => {
	const { page, place, session, show, button, gone } = await box();
	show();
	await button("Voice call");
	const item = { kind: "thing", thing: place.thing } as const;
	const offer = (shown: boolean) => page.things.setSwitch({ workspace: session, item, shown });
	await offer(false);
	await gone("Voice call");
	assert.ok(page.screen.queryByRole("button") === null);
	await offer(true);
	await button("Voice call");
});

it("turns the hang-up off and on, and takes only whole minutes in range", async () => {
	const { page, place, settings, press, button } = await open();
	const saves = () => page.calls.log.filter(({ method }) => method === "setSettings");
	page.render(<Settings {...place} />);
	// The last part to come in, above the rows pressed here.
	await button("Sign in to OpenAI Codex");
	await press(/Minutes until it hangs up/);
	const field = await page.screen.findByRole("textbox", { name: /Minutes until it hangs up/ });
	await page.user.clear(field);
	await page.user.type(field, "241");
	await press("Save");
	await page.screen.findByText("Enter a whole number from 1 to 240.");
	assert.deepEqual(saves(), []);
	await page.user.clear(field);
	await page.user.type(field, "25");
	await press("Save");
	await waitFor(() => assert.equal(settings.value.idleMinutes, 25));
	const idle = await page.screen.findByRole("switch", { name: /Hang up when nobody speaks/ });
	await page.user.click(idle);
	await waitFor(() => assert.equal(settings.value.idleMinutes, null));
	await page.user.click(idle);
	await waitFor(() => assert.equal(settings.value.idleMinutes, 10));
	assert.equal(saves().length, 3);
});

it("signs in to a missing provider with Pi's own form, and shows it connected", async () => {
	const { page, place, save, press, gone } = await open();
	await save({ provider: "grok", grok: { ...defaultVoiceSettings.grok, access: "api_key" } });
	page.render(<Settings {...place} />);
	await page.screen.findByText("Not connected");
	await press("Add an API key for xAI");
	await page.user.type(await page.screen.findByLabelText(/key/i, { selector: "input" }), "not-a-real-key");
	await press("Continue");
	const link = await page.screen.findByRole("link", { name: /Connected: xAI/ });
	await gone("Add an API key for xAI");
	const made = (await page.things.placesIn(page.pi)).filter(({ kind }) => kind === "pi.providers.xai");
	assert.equal(made.length, 1, "one model provider of Pi's own");
	assert.ok(link.getAttribute("href")?.includes(made[0]?.thing ?? "none"), "it leads to that provider's settings");
	assert.ok(!document.body.innerHTML.includes("not-a-real-key"));
});

it("shows both sign-ins OpenAI's API models need, and offers none where the settings are read only", async () => {
	const { page, place, save, button, gone } = await open();
	await save({ openai: { ...defaultVoiceSettings.openai, model: "realtime-2.1", apiProvider: "Work" } });
	page.render(<Settings {...place} />);
	await button("Add an API key for OpenAI");
	await button("Sign in to OpenAI Codex");
	await page.screen.findByText(/only the sign-in named Work/);
	page.render(<Settings {...place} readOnly />);
	await gone("Sign in to OpenAI Codex");
	assert.equal(page.screen.getAllByText("Not connected").length, 2);
	assert.equal(page.screen.getAllByText(/Sign in there: open Edit where it lives/).length, 2);
});

it("leads to the settings from a failed call only when signing in would mend it", async () => {
	const { page, show, press, button, gone } = await box();
	const { started, tell } = playCalls(page);
	microphone();
	show();
	await press("Voice call");
	await waitFor(() => assert.deepEqual(started, ["call"]));
	tell({ type: "error", message: "No sign-in.", signIn: true });
	await page.screen.findByText("No sign-in.");
	await button("Connect in Live Voice settings");
	await press("Dismiss");
	await press("Voice call");
	await waitFor(() => assert.equal(started.length, 2));
	tell({ type: "error", message: "Too busy." });
	await page.screen.findByText("Too busy.");
	await gone("Connect in Live Voice settings");
});

it("writes a call's time", () => {
	assert.deepEqual([0, 61_000, 3_600_000, 36_061_999].map(clock), ["0:00", "1:01", "1:00:00", "10:01:01"]);
});

it("tells the session's worker of a dictation, and shows what it answers", async () => {
	const { page, place, show, press, button, inserted } = await box();
	const tracks = microphone();
	show();
	await press("Dictate");
	await page.screen.findByText(/^Voice needs a matching xAI/);
	assert.equal(tracks[0]?.readyState, "ended");
	assert.deepEqual(inserted, []);
	await button("Dictate");
	// The way to the sign-in: the settings, where they live.
	await press("Connect in Live Voice settings");
	await waitFor(() => assert.ok(location.href.includes(place.thing), location.href));
	await page.loaded();
});
