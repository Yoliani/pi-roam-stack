// Stands in for this repository's Agent harnesses: a model provider of its kind. `pi.ts` makes it from Pi's test models.
import { arr, editor, obj, opt, plugin, str } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";

export const HarnessProvider = plugin("edgardo.harnesses").thing("provider", {
	implements: ModelProvider,
	version: 2,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({ script: opt(arr(str({ max: 10_000 }))) }),
});
