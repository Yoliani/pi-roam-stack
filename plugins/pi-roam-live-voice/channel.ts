import { reportError } from "@earendil-works/pi-roam/v1";
import { conceal } from "./conceal.ts";
import type { VoiceEvent, VoiceInput, VoiceStart, VoiceTransfer } from "./contract.ts";
import { type IdleWatch, idleWatch } from "./idle.ts";
import type { VoiceContext, VoiceSession } from "./provider.ts";
import { isBase64 } from "./shared/base64.ts";
import { SignInNeeded } from "./sign-in.ts";

type Transport = Pick<VoiceContext, "emit" | "signal" | "drain" | "end" | "speaking"> & {
	/** Resolves once the page has let go of the caller's previous call. */
	takeOver: () => Promise<void>;
	/** Resolves once the caller is with the other conversation. */
	move: (to: Omit<VoiceTransfer, "type" | "id">) => Promise<void>;
	/** Never shows `secret` in a message to the page. */
	conceal: (secret: string) => void;
};
type Notice = (state: "active" | "ended") => Promise<void>;
type Connected = {
	live: VoiceSession;
	notice?: Notice;
	/** Hangs up after this long with nobody speaking and no request at work. Left out: never. */
	idleMs?: number | undefined;
};
type Connect = (
	request: VoiceStart,
	transport: Transport,
	active: () => VoiceSession | undefined,
) => Promise<Connected>;

/**
 * How long a page may be silent before its call ends. It pings every 10 s, but a browser lets the timers of a page in
 * the background run once a minute only.
 */
export const LOST_MS = 90_000;
/** 24 kHz mono 16-bit PCM. */
const PCM_BYTES_PER_MS = 48;

const IDLE_WARNING =
	"Nobody has spoken for a while. In one short sentence, tell the caller that this call hangs up in about 30 seconds unless they say something. Do not start or repeat any work.";

// One held Chord remote per recording. A hold can outlive its page briefly;
// the heartbeat also bounds a half-open connection without relying on release.
export function voiceChannel(output: (event: VoiceEvent) => void, connect: Connect) {
	const abort = new AbortController();
	const { signal } = abort;
	const secrets: string[] = [];
	let started = false;
	let session: VoiceSession | undefined;
	let notice: Notice | undefined;
	let idleMs: number | undefined;
	let idle: IdleWatch | undefined;
	let working = false;
	let connected = false;
	let pendingNotice = Promise.resolve();
	function announce(state: "active" | "ended") {
		if (!notice) return;
		pendingNotice = notice(state).catch((error) => reportError(`voice: the call's ${state} notice failed`, error));
	}
	let finishing = false;
	let timeout: ReturnType<typeof setTimeout> | undefined;
	const drains = new Map<string, () => void>();
	const answers = new Map<string, PromiseWithResolvers<void>>();
	let serial = 0;
	let messages: string[] = [];
	function flush() {
		const [first] = messages;
		if (first === undefined || signal.aborted) return;
		const batch = messages;
		messages = [];
		output(batch.length === 1 ? { type: "data", data: first } : { type: "batch", messages: batch });
	}
	function emit(event: VoiceEvent) {
		if (signal.aborted) return;
		// Chord limits outstanding events. Keep a whole WebRTC context burst in order.
		if (event.type === "data") {
			if (!messages.length) queueMicrotask(flush);
			messages.push(event.data);
			return;
		}
		flush();
		if (event.type === "audio") idle?.voice((event.data.length * 3) / 4 / PCM_BYTES_PER_MS);
		else if (event.type === "clear") idle?.silenced();
		else if (event.type === "tasks") {
			working = event.pending > 0;
			idle?.working(working);
		}
		output(
			event.type === "error" || event.type === "notice"
				? { ...event, message: conceal(event.message, secrets) }
				: event,
		);
	}
	function speaking(role: "user" | "assistant") {
		if (role === "user") idle?.active();
		else idle?.voice();
	}
	function watchIdle() {
		if (!idleMs) return;
		idle = idleWatch(idleMs, {
			warn(ms) {
				emit({ type: "idle", seconds: Math.round(ms / 1000) });
				session?.announce?.(IDLE_WARNING);
			},
			stayed: () => emit({ type: "idle", seconds: 0 }),
			hangUp() {
				try {
					emit({ type: "ended", idle: true });
				} finally {
					void close();
				}
			},
		});
		idle.working(working);
	}
	/** `live`, whose news for the caller also says that the call is in use. */
	function attended(live: VoiceSession): VoiceSession {
		const { announce, outcome } = live;
		return {
			...live,
			...(announce && {
				announce(text) {
					idle?.active();
					announce(text);
				},
			}),
			...(outcome && {
				outcome(text, delegationId) {
					idle?.active();
					outcome(text, delegationId);
				},
			}),
		};
	}
	let news: VoiceSession | undefined;
	function close() {
		if (signal.aborted) return pendingNotice;
		clearTimeout(timeout);
		idle?.close();
		const prior = session;
		session = undefined;
		news = undefined;
		abort.abort();
		if (connected) announce("ended");
		for (const done of drains.values()) done();
		for (const answer of answers.values()) answer.reject(new Error("The call ended first."));
		release(prior);
		return pendingNotice;
	}
	function end(error?: Error, partial?: string) {
		try {
			emit(
				error
					? {
							type: "error",
							message: error.message,
							...(partial ? { partial } : {}),
							...(error instanceof SignInNeeded ? { signIn: true } : {}),
						}
					: { type: "ended", idle: false },
			);
		} finally {
			void close();
		}
	}
	function failed(reason: unknown) {
		end(reason instanceof Error ? reason : new Error("Voice connection failed."));
	}
	function heartbeat() {
		clearTimeout(timeout);
		timeout = setTimeout(() => end(new Error("Voice connection lost.")), LOST_MS);
	}
	function drain() {
		if (signal.aborted) return Promise.resolve();
		return new Promise<void>((resolve) => {
			const id = String(++serial);
			const timer = setTimeout(() => {
				drains.get(id)?.();
				end(new Error("Voice playback timed out."));
			}, 60000);
			drains.set(id, () => {
				clearTimeout(timer);
				drains.delete(id);
				resolve();
			});
			emit({ type: "drain", id });
		});
	}
	/** Asks the page and waits for its answer, or for the call to end. */
	async function ask(event: (id: string) => VoiceEvent) {
		signal.throwIfAborted();
		const id = String(++serial);
		const answer = Promise.withResolvers<void>();
		answers.set(id, answer);
		try {
			emit(event(id));
			await answer.promise;
		} finally {
			answers.delete(id);
		}
	}
	const takeOver = () => ask((id) => ({ type: "prepared", id }));
	const move = (to: Omit<VoiceTransfer, "type" | "id">) => ask((id) => ({ type: "transfer", id, ...to }));
	async function open(request: VoiceStart) {
		const made = await connect(
			request,
			{ signal, emit, drain, end, speaking, takeOver, move, conceal: (secret) => void secrets.push(secret) },
			() => news,
		);
		if (signal.aborted) {
			release(made.live);
			return;
		}
		session = made.live;
		news = attended(made.live);
		notice = made.notice;
		idleMs = made.idleMs;
		emit({ type: "ready" });
	}
	async function finish(live: VoiceSession) {
		if (!live.finish) throw new Error("Not dictating.");
		finishing = true;
		emit({ type: "final", ...(await live.finish()) });
		await close();
	}
	function input(value: VoiceInput) {
		if (signal.aborted || !started) throw new Error("Voice session ended.");
		heartbeat();
		if (value.type === "ping") return;
		if (value.type === "stay") {
			idle?.active();
			return;
		}
		if (value.type === "drained") {
			// The worklet acknowledges the latest tail, including all earlier audio.
			if (drains.has(value.id))
				for (const [id, done] of drains) {
					done();
					if (id === value.id) break;
				}
			return;
		}
		if (value.type === "activate") {
			answers.get(value.id)?.resolve();
			return;
		}
		if (value.type === "moved") {
			if (value.error) answers.get(value.id)?.reject(new Error(value.error));
			else answers.get(value.id)?.resolve();
			return;
		}
		if (!session || finishing) return;
		try {
			switch (value.type) {
				case "connected":
					if (!connected && notice) {
						connected = true;
						announce("active");
						watchIdle();
					}
					break;
				case "finish":
					void finish(session).catch(failed);
					break;
				case "mute":
					idle?.active();
					session.mute?.(value.muted);
					break;
				case "data":
					session.data?.(value.data);
					break;
				case "audio": {
					if (value.data.length > 64000 || !isBase64(value.data, "canonical"))
						throw new Error("Invalid microphone data.");
					const pcm = Buffer.from(value.data, "base64");
					if (pcm.length % 2) throw new Error("Incomplete microphone sample.");
					session.audio(pcm);
					break;
				}
			}
		} catch (error) {
			failed(error);
		}
	}
	return {
		close,
		input,
		start(request: VoiceStart) {
			if (started || signal.aborted) throw new Error("Start a new voice session.");
			started = true;
			heartbeat();
			void open(request).catch(failed);
		},
	};
}

/** Lets go of a provider's side of a call; a failure there is nobody's to wait for. */
function release(live: VoiceSession | undefined) {
	void Promise.resolve(live?.close()).catch((error) => reportError("voice: a call did not close cleanly", error));
}
