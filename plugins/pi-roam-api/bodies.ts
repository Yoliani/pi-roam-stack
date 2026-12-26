// What the API takes in: the bodies' shapes, checked before anything acts on them.

import { obj, oneOf, opt, type Schema, type Static, str, TypedPath, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { checkValue, type HttpRequest } from "@earendil-works/pi-roam/v1/server";
import { Refusal } from "./refusal.ts";

/** The largest body taken, in bytes. */
export const BODY_MAX = 256 * 1024;

const ModelProviderId = str<ModelChoice["provider"]>({ min: 1, max: 200 });
const ModelName = str<ModelChoice["model"]>({ min: 1, max: 200 });

const Text = str({ min: 1, max: 200_000 });

export const StartBody = obj({
	project: WorkspaceId,
	name: opt(str({ min: 1, max: 200 })),
	message: opt(Text),
	model: opt(obj({ provider: ModelProviderId, model: ModelName, thinking: opt(ThinkingLevel) })),
	location: opt(obj({ machine: MachineId, folder: opt(TypedPath) })),
});

/** What starts a session (see `StartBody`). */
export type StartBody = Static<typeof StartBody>;

export const SendBody = obj({ text: Text, whenBusy: opt(oneOf("steer", "queue")) });

/** The body of `request` as `schema` has it. What is wrong is said by its place, never by its value. */
export async function bodyOf<S extends Schema>(request: HttpRequest, schema: S): Promise<Static<S>> {
	const value = await request.json(BODY_MAX);
	const wrong = checkValue(schema, value);
	if (wrong !== undefined) throw new Refusal("bad_request", wrong);
	// Cast: just checked.
	return value as Static<S>;
}

const REQUEST_ID = /^[\x21-\x7e]{8,200}$/;

/** The id its sender gave a request that acts, so that a repeat of it acts once. */
export function requestId(request: HttpRequest): string {
	const id = request.headers.get("idempotency-key") ?? "";
	if (!REQUEST_ID.test(id))
		throw new Refusal(
			"bad_request",
			"Send an `Idempotency-Key` header: 8 to 200 characters without spaces, new for each thing you ask for, the same when you ask again.",
		);
	return id;
}

/** Query value `name` as a whole number from `least` to `most`; `otherwise` when it is left out. */
export function numberIn<T>(request: HttpRequest, name: string, least: number, most: number, otherwise: T): number | T {
	const text = request.query.get(name);
	if (text === null) return otherwise;
	const value = /^\d{1,15}$/.test(text) ? Number(text) : Number.NaN;
	if (!(value >= least && value <= most))
		throw new Refusal("bad_request", `\`${name}\` is a whole number from ${least} to ${most}.`);
	return value;
}
