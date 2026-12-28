// Stands in for this repository's Automations plugin: it wants what a test says, and keeps what it is told.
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

const Event = oneOf("checks", "review");
const Want = obj({ host: str(), owner: str(), repo: str(), event: Event, branch: str() });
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
const Trouble = obj({ kind: oneOf("noGh", "signedOut", "limited", "gone", "noBranch", "failed"), detail: str() });
const Listeners = plugin("edgardo.automations").local("github", {
	version: 1,
	params: {},
	members: {
		wanted: method(obj({}), arr(obj({ automation: str(), want: Want }))),
		looked: method(
			obj({
				automation: str(),
				want: Want,
				looked: obj({ happened: arr(Happened), trouble: union([Trouble, nul()]) }),
			}),
		),
	},
});

export default defineFacet((host) => {
	const test = (globalThis as { pullsTestListeners?: { wanted: never[]; told: unknown[] } }).pullsTestListeners;
	host.serve(Listeners, () => ({
		wanted: async () => test?.wanted ?? [],
		looked: async (told) => {
			test?.told.push(told);
			return null;
		},
	}));
});
