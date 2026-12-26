// A key's text: `piapi_<id>_<secret>`. The id finds the row; the secret is 32 random bytes, so its plain SHA-256 is
// enough to keep: nobody can try them all.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const TOKEN = /^piapi_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;

/** Compared against where there is no such key, so an unknown id takes the same steps as a wrong secret. */
const NO_HASH = "0".repeat(64);

/** A new key: its id, its text to show once, and the hash to keep. */
export function newToken(): { readonly id: string; readonly token: string; readonly hash: string } {
	const id = randomBytes(8).toString("hex");
	const token = `piapi_${id}_${randomBytes(32).toString("base64url")}`;
	return { id, token, hash: sha256(token) };
}

/** The key's text in an `Authorization` header and its id; `undefined` for anything that is no key. */
export function bearer(header: string | null): { readonly id: string; readonly token: string } | undefined {
	const token = /^Bearer +(\S+)$/i.exec(header ?? "")?.[1];
	const id = TOKEN.exec(token ?? "")?.[1];
	return token === undefined || id === undefined ? undefined : { id, token };
}

/** Whether `token` is the one whose hash is `hash` (`undefined`: no such key, so never), in constant time. */
export function tokenMatches(token: string, hash: string | undefined): boolean {
	const same = timingSafeEqual(Buffer.from(sha256(token), "hex"), Buffer.from(hash ?? NO_HASH, "hex"));
	return same && hash !== undefined;
}

/** The SHA-256 of `text` in hex. */
export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
