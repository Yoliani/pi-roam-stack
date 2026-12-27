import { councilPlugin } from "./plugin.ts";
export const messages = councilPlugin.messages({
	en: {
		tickRead: "Read",
		tickAsk: "Ask",
		tickEdit: "Edit",
		tooMany: (n: number) => `${n}`,
		noDiscussion: "x",
		underWay: "x",
		modelGone: (n: string) => n,
		missing: (w: string) => w,
	},
});
