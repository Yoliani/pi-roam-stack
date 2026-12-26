import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	type Action,
	PageConnection,
	useCommand,
	useLinks,
	useMessages,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import type { VoiceChannel, VoiceControlsSettings, VoiceEvent, VoiceTransfer } from "../contract.ts";
import { type CallEvent, startVoice, type VoiceHandle } from "../media.ts";
import { messages } from "../messages.ts";
import { commands } from "./commands.ts";

// The page owns calls. The initiating action pins its original channel even
// when that conversation's composer disappears or another pane takes focus.
type Stage = Extract<VoiceEvent, { type: "stage" }>["stage"];
export type Call = {
	handle: VoiceHandle;
	/** The chat being talked to. */
	session: SessionId;
	ready: boolean;
	muted: boolean;
	silenced: boolean;
	paused: boolean;
	notice: string;
	/** What it does before it is connected. */
	stage: Stage;
	/** When the caller was first connected. A call passed on goes on counting. */
	since: number | undefined;
	/** When it hangs up because nobody speaks. */
	hangsUpAt: number | undefined;
	tasks: number;
	/** Whether this side of a transfer speaks with the other voice. */
	alternate: boolean;
};
/** Where the caller asked to go. Their call here goes on until that side is ready. */
type Move = VoiceTransfer & {
	source: VoiceHandle;
	timer: number;
	joining?: VoiceHandle;
};
let move: Move | undefined;
const MOVE_TIMEOUT_MS = 60_000;
/** The call ended by itself, for no error. */
export const IDLE_ENDED = Symbol("idle");
/** Why a call or dictation failed. `signIn`: the settings offer what would mend it. */
export type Failure = {
	message: string;
	signIn?: true | undefined;
	/** Only loading the page again helps. */
	reload?: true | undefined;
};
/** A call that failed, and the chat it was in. */
type FailedCall = Failure & { session: SessionId };
let state: Call | FailedCall | typeof IDLE_ENDED | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
function publish(next: typeof state) {
	state = next;
	for (const notify of listeners) notify();
}
export function isCall(now: typeof state): now is Call {
	return typeof now === "object" && "handle" in now;
}
function current() {
	return isCall(state) ? state : undefined;
}
function setMove(next: Move | undefined) {
	window.clearTimeout(move?.timer);
	move = next;
	for (const notify of listeners) notify();
}
export function useMove() {
	return useSyncExternalStore(subscribe, () => move);
}
/** The session to show again after a transfer failed. */
let goBack: SessionId | undefined;
/** The caller stays where they are, and Pi hears why. */
function stay(reason: string) {
	const failed = move;
	if (!failed) return;
	goBack = failed.from.session;
	setMove(undefined);
	failed.joining?.close();
	note(reason);
	void failed.source.moved(failed.id, reason).catch(() => {});
}
function end(error?: Failure | typeof IDLE_ENDED) {
	const prior = current();
	if (move) {
		const { joining } = move;
		setMove(undefined);
		joining?.close();
	}
	publish(typeof error === "object" ? prior && { ...error, session: prior.session } : error);
	prior?.handle.close();
}
function update(change: Partial<Call>) {
	const call = current();
	if (call) publish({ ...call, ...change });
}
/** Composers of the session a caller is moving to. */
let waiting = 0;
export function awaitCaller() {
	waiting++;
	return () => {
		waiting--;
	};
}
export function useCalling() {
	return useSyncExternalStore(subscribe, () => !!current());
}
export function startCall(
	send: Access<typeof VoiceChannel, "send">,
	action: Action,
	settings: VoiceControlsSettings,
	session: SessionId,
) {
	if (current()) return;
	const handle = startVoice(send, action, settings, "call", (event) => receive(handle, event));
	publish({
		handle,
		session,
		ready: false,
		muted: settings.provider === "gemini" && settings.manual,
		silenced: false,
		paused: false,
		notice: "",
		stage: "connecting",
		since: undefined,
		hangsUpAt: undefined,
		tasks: 0,
		alternate: false,
	});
}
/** Joins the caller to the conversation they were passed to. */
export function joinCall(send: Access<typeof VoiceChannel, "send">, action: Action, settings: VoiceControlsSettings) {
	const to = move;
	const call = current();
	if (!to || to.joining || !call) return;
	const alternate = !call.alternate;
	const { from, note, id, source } = to;
	let muted = call.muted;
	const handle = startVoice(
		send,
		action,
		settings,
		"call",
		(event) => {
			if (current()?.handle === handle) {
				// Someone who muted themselves stays muted.
				if (event.type === "ready" && muted) handle.mute(true);
				receive(handle, event);
				return;
			}
			if (move?.joining !== handle) return;
			if (event.type === "error") stay(event.message);
			else if (event.type === "ended") stay("The call there ended.");
			else if (event.type === "prepared") {
				const now = current();
				if (!now) return;
				muted = now.muted;
				setMove(undefined);
				handle.silence(now.silenced);
				publish({
					handle,
					session: to.session,
					ready: false,
					muted,
					silenced: now.silenced,
					paused: false,
					notice: "",
					stage: "connecting",
					since: now.since,
					hangsUpAt: undefined,
					tasks: 0,
					alternate,
				});
				// Only one side holds the microphone at a time.
				void source
					.moved(id)
					.catch(() => {})
					.then(() => handle.activate(event.id));
			}
		},
		{ from, note, alternate },
	);
	setMove({ ...to, joining: handle });
}
/** How long a notice stands under the call's state. */
const NOTICE_MS = 15_000;
let noticeTimer: number | undefined;
function note(notice: string) {
	window.clearTimeout(noticeTimer);
	update({ notice });
	noticeTimer = window.setTimeout(() => update({ notice: "" }), NOTICE_MS);
}
function receive(handle: VoiceHandle, event: CallEvent) {
	if (current()?.handle !== handle) return;
	switch (event.type) {
		case "transfer":
			if (move) {
				void handle.moved(event.id, "Already moving.").catch(() => {});
				break;
			}
			setMove({
				...event,
				source: handle,
				timer: window.setTimeout(() => stay("That conversation did not answer in time."), MOVE_TIMEOUT_MS),
			});
			break;
		case "tasks":
			update({ tasks: event.pending });
			break;
		case "ready":
			update({ ready: true, stage: "connected", since: current()?.since ?? Date.now() });
			break;
		case "notice":
			note(event.message);
			break;
		case "stage":
			update({ stage: event.stage });
			break;
		case "idle":
			update({ hangsUpAt: event.seconds ? Date.now() + event.seconds * 1000 : undefined });
			break;
		case "paused":
			update({ paused: event.paused });
			break;
		case "error":
			end({ message: event.message, signIn: event.signIn, reload: event.reload });
			break;
		case "ended":
			end(event.idle ? IDLE_ENDED : undefined);
			break;
	}
}
function mute() {
	const call = current();
	if (!call?.ready) return;
	const muted = !call.muted;
	call.handle.mute(muted);
	update({ muted });
}
function silence() {
	const call = current();
	if (!call) return;
	const silenced = !call.silenced;
	call.handle.silence(silenced);
	update({ silenced });
}
function stop() {
	end();
}
export function CallLifetime() {
	const call = useSyncExternalStore(subscribe, () => state);
	const connection = useRegistry(PageConnection);
	const { t } = useMessages(messages);
	const links = useLinks();
	const to = useMove();
	const session = to?.session;
	const opening = to?.id;
	useEffect(() => {
		if (!session || !opening) return;
		// The composer of the conversation takes the call from here.
		const timer = window.setTimeout(() => {
			if (!move?.joining && !waiting) links.open({ kind: "workspace", workspace: session });
		});
		return () => window.clearTimeout(timer);
	}, [session, opening, links]);
	useEffect(() => {
		if (to || !goBack) return;
		links.open({ kind: "workspace", workspace: goBack });
		goBack = undefined;
	}, [to, links]);
	const live = isCall(call) ? call : undefined;
	useCommand(commands.voice, live ? stop : undefined);
	useCommand(commands.mute, live?.ready ? mute : undefined);
	useLayoutEffect(() => () => end(), []);
	useLayoutEffect(() => {
		if (connection !== "connected" && current()) end({ message: t("lost") });
	}, [connection, t]);
	return null;
}
/** The call as it stands, or why the last one failed. */
export function useCall() {
	return useSyncExternalStore(subscribe, () => state);
}
function stayOnCall() {
	current()?.handle.stay();
}
export const callActions = { mute, silence, stop, stay: stayOnCall };
