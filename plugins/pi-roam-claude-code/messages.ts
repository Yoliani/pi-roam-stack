// The plugin's texts people read: the model provider's kind title and what the server tells when Claude Code is missing,
// logged out or its models can't be listed.

import { claudeCodePlugin } from "./plugin.ts";

export const messages = claudeCodePlugin.messages({
	en: {
		kindTitle: "Claude Code",
		notInstalled:
			"Claude Code isn't installed on this machine. Install it with `npm install -g @anthropic-ai/claude-code`.",
		notLoggedIn: "Claude Code isn't logged in on this machine. Run `claude auth login` in a terminal.",
		discoveryFailed: "Claude Code couldn't list its models.",
		refreshFailed: "Claude Code couldn't list its models now.",
		signInAgain: "Claude Code manages its own login. Run `claude auth login` in a terminal, then refresh its models.",
	},
	de: {
		kindTitle: "Claude Code",
		notInstalled:
			"Claude Code ist auf diesem Rechner nicht installiert. Installiere es mit `npm install -g @anthropic-ai/claude-code`.",
		notLoggedIn:
			"Claude Code ist auf diesem Rechner nicht angemeldet. Führe `claude auth login` in einem Terminal aus.",
		discoveryFailed: "Claude Code konnte seine Modelle nicht auflisten.",
		refreshFailed: "Claude Code konnte seine Modelle jetzt nicht auflisten.",
		signInAgain:
			"Claude Code verwaltet seine Anmeldung selbst. Führe `claude auth login` in einem Terminal aus und aktualisiere dann seine Modelle.",
	},
});
