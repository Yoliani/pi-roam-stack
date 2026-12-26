// Providers' errors can quote the key they refused. People see those errors, so what looks like a key is cut out.
const KEYS = /\b(?:sk|xai|gsk)-[\w*.-]{6,}|\bAIza[\w-]{10,}|\beyJ[\w-]+\.[\w-]+\.[\w-]*|\bBearer\s+[^\s"']+/g;
const LONGEST = 1000;

/** `text` without `secrets` and without anything shaped like a key, cut to a readable length. */
export function conceal(text: string, secrets: readonly string[] = []): string {
	let shown = text;
	for (const secret of secrets) if (secret.length > 5) shown = shown.replaceAll(secret, "[hidden]");
	shown = shown.replace(KEYS, "[hidden]");
	return shown.length > LONGEST ? `${shown.slice(0, LONGEST)}…` : shown;
}
