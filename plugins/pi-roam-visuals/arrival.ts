// Whether a drawing is arriving now, so it moves once: its call ended a moment ago, while this page was open, and this
// page hasn't shown it yet. (The card's own `arrived` isn't told of a call this quick.)

const FRESH_MS = 15_000;
const seen = new Set<string>();

/** `at` is when the call ended, `opened` when the page did: a reload opens it after, so nothing moves again. */
export const arriving = (call: string, at: unknown, now = Date.now(), opened = performance.timeOrigin) =>
	typeof at === "number" && at > opened && Math.abs(now - at) < FRESH_MS && !seen.has(call);

export const arrived = (call: string) => void seen.add(call);
