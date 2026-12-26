// Hangs up a call nobody uses any more, so it stops costing money.

/** How long before the hang-up the caller is warned. */
export const IDLE_WARNING_MS = 30_000;

type IdleEffects = {
	/** The call ends in `ms` unless the caller stays. */
	warn(ms: number): void;
	/** The caller is back after a warning. */
	stayed(): void;
	hangUp(): void;
};

/**
 * The time runs from the last thing anyone said, and stands still while Pi works on a spoken request. The voice's own
 * words put the end off by one more `idleMs` at most after the caller's, so an assistant that keeps asking into an
 * empty room does not hold the call open. After the warning only the caller, or news from Pi, does.
 */
export function idleWatch(idleMs: number, effects: IdleEffects) {
	let caller = Date.now();
	let voice = caller;
	let working = false;
	let warned = false;
	let closed = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const end = () => Math.min(voice > caller ? voice : caller, caller + idleMs) + idleMs;

	function arm() {
		clearTimeout(timer);
		if (closed || working) return;
		timer = setTimeout(look, Math.max(0, end() - IDLE_WARNING_MS - Date.now()));
	}
	function look() {
		// What was said meanwhile moved the end: nothing is set anew on each word.
		if (Date.now() < end() - IDLE_WARNING_MS) return arm();
		warned = true;
		timer = setTimeout(() => {
			close();
			effects.hangUp();
		}, IDLE_WARNING_MS);
		effects.warn(IDLE_WARNING_MS);
	}
	function active() {
		if (closed) return;
		caller = Date.now();
		if (!warned) return;
		warned = false;
		arm();
		effects.stayed();
	}
	function close() {
		closed = true;
		clearTimeout(timer);
	}
	arm();
	return {
		/** The caller spoke or pressed something, or Pi has news for them. */
		active,
		/** The voice speaks, for `ms` more. */
		voice(ms = 0) {
			if (!warned) voice = Math.max(voice, Date.now()) + ms;
		},
		/** What the voice had left to say was cut off. */
		silenced() {
			voice = Math.min(voice, Date.now());
		},
		working(now: boolean) {
			if (now === working) return;
			working = now;
			active();
			arm();
		},
		close,
	};
}

export type IdleWatch = ReturnType<typeof idleWatch>;
