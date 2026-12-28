import { defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { againAll, againWhen, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Accounts, ConnectionsKind, PersonalKind } from "./contract.ts";
import { Authors } from "./worker/authors.ts";
import { connectLines, connectTool, wanting } from "./worker/connect.ts";
import { appExpander } from "./worker/mention.ts";
import { privateTool, type Source, serviceTools, skillLines, skillTool } from "./worker/tools.ts";

export default defineFacet((_host, self) => {
	const authors = new Authors();
	/** What the agents hold now. */
	let here: { readonly sources: () => readonly Source[]; readonly shut: () => boolean } | undefined;
	appExpander(
		self,
		() => here?.sources() ?? [],
		() => here?.shut() ?? false,
	);
	thingHarness(self, ConnectionsKind);
	thingHarness(self, PersonalKind);
	thingHarness(self, Accounts, (things) => {
		const usable = things.filter(({ granted }) => granted.has("use"));
		// Of the places' ones the nearest applies alone, beside the person's own.
		const held = [
			usable.findLast(({ kind }) => kind === PersonalKind.name),
			usable.findLast(({ kind }) => kind === ConnectionsKind.name),
		].flatMap((one) => {
			const use = withTicks(one?.ref, "use");
			return one && use ? [{ ref: one.ref, use }] : [];
		});
		here = undefined;
		if (held.length === 0) return {};
		const shut = held.some(({ use }) => use.shut.value);
		const sources = () =>
			held.map(
				({ ref, use }): Source => ({
					connections: use.connections.value,
					authors,
					live: async () => {
						const now = ref.state.value.kind === "live" ? withTicks(ref, "use") : undefined;
						if (!now) throw new Error("This connection is no longer available here");
						return now;
					},
				}),
			);
		here = { sources, shut: () => held.some(({ use }) => use.shut.value) };
		const now = sources();
		return {
			tools: [
				...(shut ? [privateTool()] : []),
				...connectTool(now, sources),
				...skillTool(now),
				...serviceTools(now),
			],
			prompt: [
				{
					key: "connections-shut",
					render: () => (held.some(({ use }) => use.shut.value) ? SHUT : undefined),
				},
				{
					key: "connections-connect",
					render: () => {
						const { ended, fresh } = wanting(sources());
						return ended.length + fresh.length > 0 ? connectLines(sources()) : undefined;
					},
				},
				{ key: "connections-skills", render: () => skillLines(sources()) },
			],
			again: againAll(
				...held.map(({ use }) =>
					againAll(
						againWhen([use.connections], (now) => now),
						againWhen([use.shut], (now) => now),
					),
				),
			),
		};
	});
});

const SHUT =
	"Accounts people connected for themselves (mail, files or others) work only in a chat their owner is alone in, so not here: others can open this one. If you are asked for something that needs one, call mcp__edgardo_connections__private_chat once: it shows the person a button to make this chat private. Then say in one sentence that their own accounts only work in a private chat, and that others can no longer open it then.";
