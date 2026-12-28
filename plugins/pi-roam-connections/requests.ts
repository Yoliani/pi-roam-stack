// The questions a person answers: a service's own (`ApprovalRequest`), Pi's where a rule says ask (`ConsentRequest`), and
// an agent's that needs a service nobody connected yet (`ConnectRequest`).
// Adapted from howaboua-agent-stuff, MIT, (c) 2026 Igor Warzocha (THIRD-PARTY-NOTICES).
import {
	editor,
	invalid,
	type JsonValue,
	map,
	obj,
	opt,
	participant,
	type Static,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { About } from "./about.ts";
import { AccountId, CallId } from "./activity.ts";
import { Mail } from "./mail.ts";
import { Card } from "./pack.ts";
import { connectionsPlugin } from "./plugin.ts";
import { readQuestion } from "./question.ts";
import { ServiceId, titleOf } from "./services.ts";

/** Which account it is for, and how an added service is shown: its name, and the server it really is. */
const SHOWN = { title: opt(str()), host: opt(str()), account: opt(str()) };

const named = (title: string, account?: string) => (account && account !== title ? `${title} (${account})` : title);

/** Later versions only added what may be missing: what an older one kept reads the same now. */
const OLDER = { input: (old: JsonValue) => old as never, answer: (old: JsonValue) => old as never };

const Input = obj({
	...SHOWN,
	service: ServiceId,
	tool: str(),
	/** The question as the service sent it, read again wherever it is shown or checked. */
	params: unknown(),
});
export type ApprovalInput = Static<typeof Input>;
const Answer = obj({ choice: str({ min: 1, max: 200 }) });
export type ApprovalAnswer = Static<typeof Answer>;

/** Agents raise it. A person who may edit the session answers it, for a personal account only its owner. */
export const ApprovalRequest = connectionsPlugin.request("approval", {
	version: 3,
	migrate: OLDER,
	input: Input,
	answer: Answer,
	raisedBy: "agents",
	workerRaise: true,
	// The waiting call learns the answer itself.
	notice: false,
	answeredBy: { atLeast: editor },
	title: "Connections",
	describe: ({ account, service, title }) =>
		`${named(titleOf(service, title), account)} asks before your agent goes on`,
	waiting: "Waiting for an answer",
	validateAnswer: ({ params }, { choice }) => {
		if (!readQuestion(params).values.includes(choice))
			throw invalid("args", "connections: the service didn't offer this answer");
	},
});

/** A value as text, the same whatever order its keys came in. */
export const same = (value: unknown): string => JSON.stringify(sorted(value));
function sorted(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(sorted);
	if (typeof value !== "object" || value === null) return value;
	return Object.entries(value)
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([key, inner]) => [key, sorted(inner)]);
}

const CALL = {
	service: ServiceId,
	/** Which account it is for, as a person reads it. */
	account: opt(str()),
	tool: str(),
	/** What goes to the service, whole: the person says yes to exactly this. */
	arguments: map(unknown()),
	line: CallId,
	/** For a mail: how it will go out, as the server read it. */
	mail: opt(Mail),
	/** How the call was shown, as the server made it. Without it the call is shown under its own names. */
	card: opt(Card),
	/** Which mail or file it is about, as the server named it. */
	about: opt(About),
};
const ConsentInput = obj({ ...CALL, ...SHOWN });
export type ConsentInput = Static<typeof ConsentInput>;
/** A yes names the whole call: what the server compares with the one that then goes out. */
const ConsentAnswer = obj({ yes: obj(CALL) });
export type ConsentAnswer = Static<typeof ConsentAnswer>;

/** The same people answer it: with a yes to one call, or a decline. */
export const ConsentRequest = connectionsPlugin.request("consent", {
	version: 8,
	migrate: OLDER,
	input: ConsentInput,
	answer: ConsentAnswer,
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: editor },
	title: "Connections",
	describe: ({ account, service, title }) => `Your agent wants to use ${named(titleOf(service, title), account)}`,
	waiting: "Waiting for an answer",
	validateAnswer: ({ about, account, arguments: args, card, line, mail, service, tool }, { yes }) => {
		const shown = { ...(mail ? { mail } : {}), ...(card ? { card } : {}), ...(about ? { about } : {}) };
		const more = { ...(account === undefined ? {} : { account }), ...shown };
		if (same(yes) !== same({ service, tool, arguments: args, line, ...more }))
			throw invalid("args", "connections: this answer belongs to another call");
	},
});

const ConnectInput = obj({
	/** The service by its name (`CONNECTABLE`), or the title of an added one whose sign-in ended. */
	service: str({ min: 1, max: 80 }),
	/** The account to sign in to again; left out: a new one. */
	account: opt(AccountId),
});
export type ConnectInput = Static<typeof ConnectInput>;
const ConnectAnswer = obj({ account: AccountId });
export type ConnectAnswer = Static<typeof ConnectAnswer>;

/**
 * An agent needs a service. The person who asked it for something connects it from the card, or doesn't. The answer
 * grants nothing: it only says which account to look for, and the agent gets what the rules of that one give anyway.
 */
export const ConnectRequest = connectionsPlugin.request("connect", {
	version: 1,
	input: ConnectInput,
	answer: ConnectAnswer,
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	title: "Connections",
	describe: ({ account, service }) =>
		account ? `Your agent needs you to sign in to ${service} again` : `Your agent would like to use ${service}`,
	waiting: "Waiting for an answer",
});
