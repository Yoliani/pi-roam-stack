// A refusal of the API: its status, a code for programs and a sentence for people. Its text never repeats what was sent.

import { isChordError } from "@earendil-works/pi-roam/v1";
import { HttpFailure, type HttpResponse } from "@earendil-works/pi-roam/v1/server";

/** Every code the API refuses with, and its status. */
const STATUS = {
	bad_request: 400,
	no_key: 401,
	bad_key: 401,
	key_revoked: 401,
	key_expired: 401,
	maker_lost_access: 403,
	not_allowed: 403,
	not_found: 404,
	request_id_used: 409,
	start_unknown: 409,
	too_large: 413,
	too_many: 429,
	unavailable: 503,
} as const;

/** A refusal's code (see `STATUS`). */
export type RefusalCode = keyof typeof STATUS;

/** Thrown to answer a request with a refusal. */
export class Refusal extends Error {
	readonly code: RefusalCode;
	readonly headers: Readonly<Record<string, string>>;

	constructor(code: RefusalCode, message: string, headers: Readonly<Record<string, string>> = {}) {
		super(message);
		this.code = code;
		this.headers = headers;
	}
}

/**
 * `error` as the refusal it is; `undefined` for a fault of the server's. `limited`: its key is limited to projects, or
 * not known; it gets none of Pi's own words, which may name places beyond them.
 */
export function refusalOf(error: unknown, limited: boolean): Refusal | undefined {
	if (error instanceof Refusal) return error;
	if (error instanceof HttpFailure)
		return error.status === 413
			? new Refusal("too_large", "The body is too large.")
			: new Refusal("bad_request", "The body is not JSON.");
	// Pi's own answers: to the person the key acts for, in its own words.
	const said = (message: string) => (limited ? PI_REFUSED : message);
	if (isChordError(error, "forbidden")) return new Refusal("not_allowed", said(error.message));
	if (isChordError(error, "invalid")) return new Refusal("bad_request", said(error.message));
	return undefined;
}

const PI_REFUSED =
	"Pi refused this: the person who made this key may not do it, or what you asked for (a model, say) isn't offered there.";

/** `refusal` as the answer to a request. */
export function refused({ code, message, headers }: Refusal): HttpResponse {
	return { kind: "json", status: STATUS[code], headers, value: { error: { code, message } } };
}
