// A provider's client as the person gives it to Pi: the file Google Cloud lets them download.
import { isRecord } from "./json.ts";

export interface Client {
	readonly id: string;
	readonly secret: string;
}
/** `wrongType`: a client made for a web page, which can't come back to this machine. */
export type ClientProblem = "notAClient" | "wrongType";

export function readClient(text: string): Client | ClientProblem {
	let file: unknown;
	try {
		file = JSON.parse(text);
	} catch {
		return "notAClient";
	}
	if (!isRecord(file)) return "notAClient";
	const { installed } = file;
	if (!isRecord(installed)) return isRecord(file.web) ? "wrongType" : "notAClient";
	const { client_id: id, client_secret: secret } = installed;
	if (typeof id !== "string" || !id.endsWith(".apps.googleusercontent.com")) return "notAClient";
	return typeof secret === "string" && secret !== "" ? { id, secret } : "notAClient";
}

/** An app a person registered at a service for Pi. Some services give it no secret. */
export interface OwnApp {
	readonly id: string;
	readonly secret?: string;
}
/** Where the browser comes back to with such an app. Services compare it letter by letter, so it is always the same. */
export const RETURN_PORT = 21847;
export const RETURN_ADDRESS = `http://127.0.0.1:${RETURN_PORT}/callback`;

const PART = /^[\x21-\x7e]{1,1000}$/;
export function readOwnApp(text: string): OwnApp | "wrongApp" {
	let given: unknown;
	try {
		given = JSON.parse(text);
	} catch {
		return "wrongApp";
	}
	if (!isRecord(given)) return "wrongApp";
	const { id, secret = "" } = given;
	if (typeof id !== "string" || !PART.test(id) || typeof secret !== "string") return "wrongApp";
	if (secret === "") return { id };
	return PART.test(secret) ? { id, secret } : "wrongApp";
}
