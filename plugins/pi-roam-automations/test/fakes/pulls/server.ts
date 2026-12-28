// Stands in for this repository's Pull requests plugin: it answers what a test says is on GitHub.
import {
	arr,
	bool,
	defineFacet,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	plugin,
	str,
	union,
} from "@earendil-works/pi-roam/v1";

const Kind = oneOf("noGh", "signedOut", "limited", "gone", "noBranch", "failed");
const Event = oneOf("checks", "review");
const Happened = obj({
	id: str(),
	event: Event,
	at: EpochMs,
	ready: bool(),
	watched: bool(),
	name: str(),
	number: int(),
	title: str(),
	branch: str(),
	by: str(),
	url: str(),
});
const GitHubNow = plugin("edgardo.pulls").local("github", {
	version: 1,
	params: {},
	members: {
		look: method(
			obj({ host: str(), owner: str(), repo: str(), event: Event, branch: str() }),
			obj({ happened: arr(Happened), trouble: union([obj({ kind: Kind, detail: str() }), nul()]) }),
		),
	},
});

export default defineFacet((host) => {
	const told = (globalThis as { automationsTestGitHub?: { asked: number; now: never } }).automationsTestGitHub;
	host.serve(GitHubNow, () => ({
		look: async () => {
			if (told === undefined) throw new Error("no test says what is on GitHub");
			told.asked++;
			return told.now;
		},
	}));
});
