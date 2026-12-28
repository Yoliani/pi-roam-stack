// Connecting one account from this page: the press opens the provider's page at once. Pi follows the sign-in and finishes
// it by itself, whatever becomes of this page; the page shows how it goes and where the account is then. Pi's own sign-in
// form isn't used: it shows a step to press for each thing this does by itself.
// A person has one sign-in at a time, seen in every window they have open. The window it was started in, also after a
// reload, goes along with it; the others only say how it ended.
import type { Context, Ctx, PiRoamPrincipal, RequestId } from "@earendil-works/pi-roam/v1";
import { type AttemptId, CredentialSignIn } from "@earendil-works/pi-roam/v1/auth";
import { useAction, useHeld, useHost } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { AccountId } from "../activity.ts";
import type { Added, PackService } from "../added.ts";
import { type Connection, Mine, type SignInNow } from "../contract.ts";
import { reasonIn, type SignInProblemKey } from "../problems.ts";
import type { ServiceId } from "../services.ts";
import { type At, MINE, managed, settled } from "./places.ts";

/** What to connect, and where it goes. */
export interface Wanted {
	readonly at: At;
	readonly service: ServiceId;
	/** The account to sign in to again; left out, a new one. */
	readonly account?: AccountId;
	/** Whether a sign-in seen from Pi is one to an account that was there. */
	readonly again?: boolean;
	/** The service, when it isn't built in. */
	readonly added?: Added;
	/** One more account of a service that is there already. */
	readonly another?: boolean;
	/** The file of a client to use from now on. */
	readonly client?: string;
	/** An added service's key. */
	readonly key?: string;
	/** Asks to send as well. Once that is allowed, agents may ask to: Pi's own card comes first each time. */
	readonly sending?: boolean;
}
export interface Connecting {
	/** What is being connected here, with the provider's page once there is one. */
	readonly now: (Wanted & { readonly url: string | undefined }) | undefined;
	readonly problem: (Wanted & { readonly why: SignInProblemKey }) | undefined;
	/** How a sign-in ended that isn't shown anywhere yet, for the first page. */
	readonly result: SignInNow | undefined;
	/** The person's own accounts. */
	readonly mine: readonly Connection[];
	/** The services used through a pack's actions. */
	readonly services: readonly PackService[];
	/** Goes to the account of a result, or back to where it can be tried again. */
	show(result: SignInNow): void;
	/** Call it in the press itself, or the browser won't open the page. */
	start(wanted: Wanted): void;
	/** The address the browser ended on, for when it couldn't load it. */
	paste(address: string): void;
	cancel(): void;
}

const NONE: readonly Connection[] = [];
/** The sign-in this window started: it is still this window's after a reload. */
const KEY = "edgardo.connections.sign-in";
const started = {
	get: () => {
		try {
			return sessionStorage.getItem(KEY) ?? "";
		} catch {
			return "";
		}
	},
	set: (id: string) => {
		try {
			sessionStorage.setItem(KEY, id);
		} catch {
			// Without it a reload only forgets which window it was.
		}
	},
};

const wantedOf = ({ account, added, again, sending, service, thing, workspace }: SignInNow): Wanted => ({
	at: thing && workspace ? { kind: "shared", workspace, thing } : MINE,
	service,
	again,
	...(account ? { account } : {}),
	...(added ? { added } : {}),
	...(sending ? { sending } : {}),
});

export function useConnect({
	asked,
	at: here,
	onAdded,
	onBack,
	onElsewhere,
	onHere,
}: {
	/** The agent's request whose card this is: it goes along with the sign-ins started from it alone, and no page with those. */
	readonly asked?: RequestId;
	/** Whose accounts this page shows. */
	readonly at: At;
	/** With `asked`: an account that needed no sign-in is there. */
	readonly onAdded?: (account: AccountId) => void;
	/** To the page of this one that shows a sign-in while it is out, or why it failed. */
	readonly onBack: (signIn: SignInNow) => void;
	/** The account is on another page. */
	readonly onElsewhere: (signIn: SignInNow) => void;
	/** The account is on this one. */
	readonly onHere: (signIn: SignInNow) => void;
}): Connecting {
	const host = useHost<PiRoamPrincipal>();
	const own = useHeld(Mine, {}, ["signIn", "connections", "services"]);
	const last = own.kind === "ready" ? own.held.data.signIn : undefined;
	const seen = last && last.asked !== asked ? null : last;
	const hold = useHeld(CredentialSignIn, {}, ["attempt"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const sign = held?.plain;
	const action = useAction();
	const side = useAction(held);
	const [id, setId] = useState(started.get);
	/** What was pressed, until Pi has it. */
	const [starting, setStarting] = useState<Wanted>();
	const [refused, setRefused] = useState<Connecting["problem"]>();
	const tab = useRef<Window | null>(null);
	const secret = useRef<string | undefined>(undefined);
	/** Tells a start that was cancelled while it was out from the one that counts. */
	const turn = useRef(0);
	const latest = useRef("");
	const handled = useRef("");
	/** Whether this page has yet to look at what came before it. */
	const arriving = useRef(true);

	const isMine = seen !== undefined && seen !== null && seen.id === id;
	const signIn = isMine ? seen : undefined;
	const theirs = held?.data.attempt;
	const attempt = signIn && theirs?.attempt === signIn.id ? theirs : undefined;
	const url = attempt?.notices.find((notice) => notice.type === "auth_url")?.url;
	const prompt = attempt?.status === "working" ? attempt.prompt : null;
	const root = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		action.overlap((context: Context) => host.root(fn, context));
	const stop = (one: AttemptId) => void side.overlap((ctx: Context) => sign!.cancel({ attempt: one }, ctx));
	const forget = () => {
		secret.current = undefined;
		// Still blank: the provider's page never came. Once it did, the tab is the person's.
		tab.current?.close();
		tab.current = null;
	};

	const step = useEffectEvent(() => {
		if (!attempt || !sign) return;
		if (url && tab.current) {
			if (!tab.current.closed) tab.current.location.href = url;
			tab.current = null;
		}
		if (prompt?.type !== "secret" || handled.current === prompt.prompt) return;
		handled.current = prompt.prompt;
		const value = secret.current;
		secret.current = undefined;
		// After a reload nobody has it any more.
		if (value === undefined) stop(attempt.attempt);
		else void side.overlap((ctx) => sign.answer({ prompt: prompt.prompt, value }, ctx));
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: each step of the sign-in is looked at once.
	useEffect(() => step(), [attempt?.attempt, prompt?.prompt, url]);

	const land = (one: SignInNow) => {
		const { thing } = one;
		if (here.kind === "shared" ? here.thing !== thing : here.kind !== "mine" || thing !== "") return onElsewhere(one);
		void root(async (ctx) => (await ctx.get(Mine, {})).seen({ id: one.id }, ctx));
		onHere(one);
	};
	const look = useEffectEvent(() => {
		if (seen === undefined) return;
		if (isMine) setStarting(undefined);
		const arrived = arriving.current;
		arriving.current = false;
		if (!seen) return starting ? undefined : forget();
		if (seen.status === "working") {
			if (isMine && arrived) onBack(seen);
			return;
		}
		if (isMine) forget();
		const isHere = here.kind === "shared" ? here.thing === seen.thing : here.kind === "mine" && seen.thing === "";
		if (seen.status === "done" && (isMine || (arrived && isHere))) land(seen);
		else if (isMine && arrived) onBack(seen);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: each turn of the sign-in is looked at once.
	useEffect(() => look(), [seen === undefined, seen?.id, seen?.status, isMine]);

	const leave = useEffectEvent(() => {
		turn.current++;
		tab.current?.close();
		// Nobody can go on with one that hasn't reached the provider's page. After that Pi goes on alone.
		if (attempt?.status === "working" && !url) stop(attempt.attempt);
	});
	useEffect(() => () => leave(), []);

	const start = (wanted: Wanted) => {
		if (!sign) return;
		const { account, added, another, at, client, key, sending, service } = wanted;
		const mine = ++turn.current;
		const open = added?.signIn === "none" && account === undefined;
		const method = client !== undefined ? "client" : key !== undefined ? "key" : sending ? "send" : "page";
		tab.current?.close();
		tab.current = open || method === "key" ? null : window.open("about:blank", "_blank");
		// The provider's page gets no handle on this one.
		if (tab.current) tab.current.opener = null;
		secret.current = client ?? key;
		setRefused(undefined);
		// What is kept for showing never holds a secret.
		const shown: Wanted = {
			at,
			service,
			again: account !== undefined,
			...(account ? { account } : {}),
			...(added ? { added } : {}),
			...(sending ? { sending } : {}),
		};
		setStarting(shown);
		void root(async (ctx): Promise<string> => {
			const manage = await managed(await settled(at, ctx), ctx);
			if (open) return manage.add(added, ctx);
			const to = account ? { account } : { ...(added ? { added } : {}), ...(another ? { another } : {}) };
			return manage.startSignIn({ service, method, ...to, ...(asked ? { asked } : {}) }, ctx);
		}).then((result) => {
			if (turn.current !== mine) {
				if (result.kind === "done" && !open) stop(result.value as AttemptId);
				return;
			}
			if (result.kind !== "done") {
				forget();
				setStarting(undefined);
				setRefused({ ...shown, why: result.kind === "failed" ? reasonIn(result.error) : "unfinished" });
				return;
			}
			latest.current = open ? "" : result.value;
			if (open && asked) {
				setStarting(undefined);
				return onAdded?.(result.value as AccountId);
			}
			started.set(result.value);
			setId(result.value);
		});
	};

	const working = signIn?.status === "working" ? wantedOf(signIn) : undefined;
	const now = starting ?? working;
	const failed = signIn?.status === "failed" ? { ...wantedOf(signIn), why: signIn.why ?? "unfinished" } : undefined;
	return {
		now: now && { ...now, url: starting ? undefined : url },
		problem: now ? undefined : (refused ?? failed),
		result: now || !seen || seen.status === "working" ? undefined : seen,
		mine: own.kind === "ready" ? own.held.data.connections : NONE,
		services: own.kind === "ready" ? own.held.data.services : [],
		show: (one) => {
			if (one.status === "done") return land(one);
			// Why it failed is shown there, as this window's own.
			started.set(one.id);
			setId(one.id);
			onBack(one);
		},
		start,
		paste: (address) => {
			if (prompt?.type === "manual_code")
				void side.overlap((ctx) => sign!.answer({ prompt: prompt.prompt, value: address }, ctx));
		},
		cancel: () => {
			turn.current++;
			setStarting(undefined);
			forget();
			const out = signIn ? (signIn.status === "working" ? signIn.id : "") : latest.current;
			if (out) stop(out as AttemptId);
		},
	};
}
