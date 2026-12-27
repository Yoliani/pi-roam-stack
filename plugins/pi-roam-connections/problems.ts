// Why a sign-in didn't work, as a word the page says in the person's language.
export const SIGN_IN_PROBLEMS = [
	"wrongClient",
	"notAClient",
	"wrongType",
	"wrongApp",
	"returnTaken",
	"unfinished",
	"unticked",
	"untickedSend",
	"notAllowed",
	"badAddress",
	"notAKey",
	"otherAccount",
	"noAddress",
	"noEdit",
	"alreadyThere",
	"stopped",
] as const;
export type SignInProblemKey = (typeof SIGN_IN_PROBLEMS)[number];

export const signInProblemOf = (text: string): SignInProblemKey =>
	SIGN_IN_PROBLEMS.find((key) => key === text) ?? "unfinished";

/** The reason inside a refusal's words. */
export const reasonIn = (words: string): SignInProblemKey =>
	SIGN_IN_PROBLEMS.find((key) => words.includes(key)) ?? "unfinished";
