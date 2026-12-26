// The request as OpenCode gets it, through pi-ai's own code for it and the session's own models. Nothing leaves here: the
// network is a stand-in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { createModels, loadProvider } from "@earendil-works/pi-roam/v1/worker";
import { ask } from "../ask.ts";
import { png } from "./pictures.ts";

it("a model the session has is asked with OpenCode's session header, another one for each look", async (t) => {
	const sent: (string | null)[] = [];
	t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
		sent.push(new Headers(init.headers).get("x-opencode-session"));
		return new Response("{}", { status: 400 });
	});
	const provider = (await loadProvider("opencode-go"))!;
	const models = createModels();
	models.setProvider({
		...provider,
		auth: { apiKey: { name: "test", resolve: async () => ({ auth: { apiKey: "test-key" } }) } },
	});
	const model = provider.getModels().find(({ input }) => input.includes("image"))!;
	const looker = {
		provider: provider.id,
		providerName: "OpenCode Go",
		model: model.id,
		name: model.name,
		perPicture: null,
	};
	const data = png(4, 4).toString("base64");
	const pictures = [{ path: "/a/shot.png", image: { type: "image" as const, data, mimeType: "image/png" } }];
	const none = () => assert.fail("the session has the model");
	const images = { prepare: async () => ({ data, mimeType: "image/png" }) };
	const sources = { images, workspace: "s1", provider: none, code: none };
	for (let each = 0; each < 2; each++)
		await ask({ looker, pictures, question: "What?" } as never, sources as never, { models }, context);
	assert.equal(new Set(sent).size, 2);
	for (const id of sent) assert.match(id ?? "", /^[0-9a-f-]{36}$/);
});
