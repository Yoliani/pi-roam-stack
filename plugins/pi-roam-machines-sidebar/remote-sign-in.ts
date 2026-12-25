// The owner's sign-in at another Pi, through Radius: its address, the page cookie and the token its socket takes.

export type SignIn = { readonly origin: string; readonly cookie: string; readonly token: string };

/** The sign-ins made, by server, used again until refused: each new one is a row in the other Pi's sign-ins. */
const signIns = new Map<string, SignIn>();

export function forgetSignIn(server: string): void {
	signIns.delete(server);
}

/** The sign-in at `server`; `grant` answers a one-minute Radius address signing in there. */
export async function signIn(
	server: string,
	grant: () => Promise<string>,
	signal: AbortSignal | undefined,
): Promise<SignIn> {
	const known = signIns.get(server);
	if (known !== undefined) return known;
	const within = signal === undefined ? {} : { signal };
	const url = await grant();
	const { origin } = new URL(url);
	const first = await fetch(url, { redirect: "manual", ...within });
	const cookie = first.headers
		.getSetCookie()
		.map((each) => each.split(";")[0])
		.join("; ");
	const second = await fetch(`${origin}/_pi-roam/sign-in/radius/`, {
		method: "POST",
		headers: { cookie, origin },
		...within,
	});
	if (!second.ok) throw new Error(`This machine's Pi refused the sign-in (${second.status}).`);
	const { token } = (await second.json()) as { token?: string };
	if (token === undefined) throw new Error("This machine's Pi refused the sign-in.");
	const made = { origin, cookie, token };
	signIns.set(server, made);
	return made;
}
