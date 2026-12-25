// The tab's piece of the address: `<host>/<owner>/<repo>/<number>`, or none for the session's own pull request.

import { checkValue } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { PullRef } from "./contract.ts";

export const pullRoute: RouteShape<PullRef | undefined> = {
	parse: ([host, owner, repo, number, ...inner]) => {
		if (host === undefined) return { value: undefined, inner: [] };
		const ref = { host, owner, repo, number: Number(number) };
		return checkValue(PullRef, ref) === undefined ? { value: ref as PullRef, inner } : undefined;
	},
	format: (ref) => (ref === undefined ? [] : [ref.host, ref.owner, ref.repo, String(ref.number)]),
};
