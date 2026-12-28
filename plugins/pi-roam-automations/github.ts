// What happens on GitHub, as an automation waits for it. This repository's Pull requests plugin reads GitHub, with the
// `gh` sign-in of this Pi's machine, in the loop it has anyway; from its version 0.5.0. The two know each other by name
// alone, so each works without the other: `GitHubNow` is Pull requests' and read when an automation is set or resumed,
// `Listeners` is this plugin's and called from that loop. What is new, and when a run comes of it, is decided here
// (`store.ts`): that loop tells all there is, again and again.

import {
	arr,
	type Ctx,
	type FacetHost,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	type PluginName,
	plugin,
	str,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Looked, Want } from "./events.ts";
import { messages } from "./messages.ts";
import type { GitHubState } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { isOwner } from "./rights.ts";
import { AutomationStore } from "./store.ts";
import type { GitHubWhen } from "./when.ts";

const PULLS = "edgardo.pulls";
/** Its first version that reads GitHub for others. */
const SINCE = [0, 5, 0];
const PATIENCE = 40_000;

const GitHubNow = plugin(PULLS).local("github", {
	version: 1,
	params: {},
	members: { look: method(Want, Looked) },
});

/** Known to Pull requests by its name (`edgardo.automations.github`, version 1). */
export const Listeners = automationsPlugin.local("github", {
	version: 1,
	params: {},
	members: {
		wanted: method(obj({}), arr(obj({ automation: str(), want: Want }))),
		looked: method(obj({ automation: str(), want: Want, looked: Looked })),
	},
});

export const wantOf = ({ kind: _kind, ...want }: GitHubWhen): Want => want;

export function serveListeners(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Listeners, (_params, self) => {
		const store = self.get(AutomationStore, {});
		const runtime = self.registry(ServerRuntime);
		return {
			wanted: async (_args, ctx) => {
				const wanted: { automation: string; want: Want }[] = [];
				for (const { automation, person, when } of await store.listening({}, ctx)) {
					if (when.kind !== "github") continue;
					// Asked each time: GitHub is read with the owner's account, for the owner alone.
					if (await runtime.value.host.root((root) => isOwner(person, root), ctx))
						wanted.push({ automation, want: wantOf(when) });
					else await store.halt({ automation, why: "notOwner" }, ctx);
				}
				return wanted;
			},
			// Cast: an id this plugin gave out.
			looked: ({ automation, want, looked }, ctx) =>
				store.looked({ automation: automation as never, want, looked }, ctx),
		};
	});
}

/** Whether Pull requests is here and new enough to read GitHub. */
export function readerOf(runtime: ServerRuntime): Exclude<GitHubState, "notOwner"> {
	const row = runtime.plugins.rows().byName(PULLS as PluginName);
	if (row === undefined || runtime.excluded().includes(PULLS as PluginName)) return "noPlugin";
	return isSince(row.manifest?.version ?? "") ? "ready" : "oldPlugin";
}

/** All that is there of what `when` waits for: it is known from then on. Refused, with why, where it can't be read. */
export async function thereNow(
	when: GitHubWhen,
	runtime: ServerRuntime,
	root: Ctx<PiRoamPrincipal>,
): Promise<string[]> {
	const reader = readerOf(runtime);
	if (reader !== "ready")
		throw invalid("args", `automations: GitHub can't be read (${reader})`, {
			message: messages.message("cantRead", reader, ""),
		});
	const looked = await runtime.host.root(
		async (own) => (await own.get(GitHubNow, {})).look(wantOf(when), own),
		withAbortSignal(AbortSignal.timeout(PATIENCE), root),
	);
	if (looked.trouble !== null)
		throw invalid("args", `automations: GitHub can't be read (${looked.trouble.kind})`, {
			message: messages.message("cantRead", looked.trouble.kind, looked.trouble.detail),
		});
	return looked.happened.map(({ id }) => id);
}

function isSince(version: string): boolean {
	const parts = version.split(/[.-]/, 3).map(Number);
	for (const [index, least] of SINCE.entries()) {
		const part = parts[index] ?? Number.NaN;
		if (part !== least) return part > least;
	}
	return true;
}
