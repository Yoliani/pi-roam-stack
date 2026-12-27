// SPIKE. What a page needs for a harness's session: the provider's title, a step's card, and the question's form.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { requestForm, TerminalIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../messages.ts";
import { HarnessEngines, HarnessQuestion, STEP_TOOL } from "./contract.ts";

export function enginePage(self: FacetSelf): void {
	thingPage(self, HarnessEngines, {
		title: messages.message("enginesTitle"),
		icon: TerminalIcon,
		views: [],
		configuration: true,
	});
	toolCard(self, STEP_TOOL, {
		describe: ({ args }) => {
			const { title, kind } = (args.kind === "object" ? args.value : {}) as { title?: string; kind?: string };
			const object = title ?? "";
			return { kind: kind === "execute" ? "command" : "tool", verb: messages.message("stepRan", object), object };
		},
		input: () => null,
	});
	requestForm(self, HarnessQuestion, ({ input, canAnswer, pending, answer }) => (
		<Stack gap="small">
			<pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{input.detail}</pre>
			<Stack direction="row" gap="small" wrap="wrap">
				{input.options.map(({ id, name, allows }) => (
					<Button
						disabled={!canAnswer || pending}
						hierarchy={allows ? "primary" : "secondary"}
						key={id}
						onClick={() => void answer({ option: id })}
					>
						{name}
					</Button>
				))}
			</Stack>
		</Stack>
	));
}
