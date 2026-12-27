// The browser's way back from a page a person signed in on: to this machine, or its last address pasted by hand.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type CredentialInteraction, returnPageHtml } from "@earendil-works/pi-roam/v1/server/auth";
import type { SignInProblemKey } from "../problems.ts";
import { RECEIVED } from "./return-page.ts";

/** Its message is one of `SIGN_IN_PROBLEMS`: the page says it to the person. */
export class SignInProblem extends Error {
	readonly key: SignInProblemKey;
	constructor(key: SignInProblemKey) {
		super(key);
		this.key = key;
	}
}

export const random = () => randomBytes(32).toString("base64url");

/** The port of an app of one's own is taken by something else on this machine. */
export const portProblem = (error: unknown): unknown =>
	(error as NodeJS.ErrnoException | undefined)?.code === "EADDRINUSE" ? new SignInProblem("returnTaken") : error;

/** Waits on this machine for the browser to come back with `state`. */
async function listen(state: string, port: number) {
	const back = Promise.withResolvers<URL>();
	back.promise.catch(() => undefined);
	const server = createServer((request, response) => {
		const url = new URL(request.url ?? "/", "http://127.0.0.1");
		const ours = url.pathname === "/callback" && url.searchParams.get("state") === state;
		const good = ours && url.searchParams.has("code");
		response.writeHead(ours ? 200 : 404, { "Content-Type": "text/html; charset=utf-8", Connection: "close" });
		response.end(good ? RECEIVED : returnPageHtml("failed"));
		if (ours) back.resolve(url);
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", (error) => reject(portProblem(error)));
		server.listen(port, "127.0.0.1", resolve);
	});
	return {
		redirect: `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`,
		back: back.promise,
		close: () => {
			server.close();
			server.closeAllConnections();
		},
	};
}

function pasted(text: string, redirect: string, state: string): URL {
	const url = URL.parse(text.trim());
	if (!url || `${url.origin}${url.pathname}` !== redirect || url.searchParams.get("state") !== state)
		throw new SignInProblem("badAddress");
	return url;
}

/**
 * Sends the person to `page` and hands the code they come back with to `then`. `port`: a fixed one, for a service that
 * wants the exact address registered; 0 takes any.
 */
export async function comeBack<T>(
	{ by, page, port = 0 }: { by: string; port?: number; page(redirect: string, state: string): string },
	{ notify, prompt, signal }: CredentialInteraction,
	then: (code: string, redirect: string) => Promise<T>,
): Promise<T> {
	const state = random();
	const local = await listen(state, port);
	const over = new AbortController();
	const until = AbortSignal.any([signal, over.signal]);
	try {
		notify({
			type: "auth_url",
			url: page(local.redirect, state),
			instructions: `Sign in on ${by}'s page, then come back to Pi.`,
		});
		const byHand = prompt({
			type: "manual_code",
			message: "If the page can't be opened after signing in, paste its address here.",
			placeholder: local.redirect,
			signal: until,
		}).then((text) => pasted(text, local.redirect, state));
		const stopped = new Promise<never>((_resolve, reject) => {
			until.addEventListener("abort", () => reject(new SignInProblem("stopped")), { once: true });
		});
		stopped.catch(() => undefined);
		byHand.catch(() => undefined);
		const url = await Promise.race([local.back, byHand, stopped]);
		const code = url.searchParams.get("code");
		if (!code) throw new SignInProblem("notAllowed");
		notify({ type: "progress", message: "Finishing signing in…" });
		return await then(code, local.redirect);
	} finally {
		over.abort();
		local.close();
	}
}
