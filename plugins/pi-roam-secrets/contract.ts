// What the plugin declares for others: the agents' tools as switches a place can turn off, and the request an agent
// raises for a key. A request's input and answer are stored, so neither has a place for a value: the card saves the
// value first, through the owner's object (`own.ts`), and then answers with nothing.

import { bool, editor, type IdOf, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { secretsPlugin } from "./plugin.ts";
import { NAME_MAX, NAME_PATTERN } from "./rules.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** The agents' tools, in the order Settings shows them. */
export const SWITCHES = ["list", "request", "run"] as const;

/** The agents' tools: one switch each, seeded in Pi, switched for a place. Pi's own thing also owns the keys' values. */
export const SecretsToolsKind = secretsPlugin.thing("tools", toolSwitches(SWITCHES, "Secrets"));
export type SecretsToolsId = IdOf<typeof SecretsToolsKind>;

/** A key's name (`rules.ts`). */
export const KeyName = str({ min: 1, max: NAME_MAX, pattern: NAME_PATTERN });

/**
 * An agent asks for a key: its name, whether a new value should replace the one there is, where to get it, and the
 * machine its commands run on when that is not This device. Raised to the owner alone, the only one able to save.
 */
export const KeyRequest = secretsPlugin.request("key", {
	version: 1,
	input: obj({ name: KeyName, replaces: bool(), url: opt(str({ max: 500 })), machine: opt(MachineId) }),
	answer: obj({}),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: editor },
	describe: ({ name }) => `Save the key ${name}`,
});

/**
 * Another plugin asks to read a key. Raised to the owner alone. `ask` names what Secrets itself noted of it: the card
 * shows that and not this input, as any plugin can raise a request and write another's name here.
 */
export const PluginKeyRequest = secretsPlugin.request("plugin-key", {
	version: 1,
	input: obj({ ask: str({ min: 1, max: 100 }), plugin: str({ min: 1, max: 200 }), name: KeyName }),
	answer: obj({}),
	answeredBy: { atLeast: editor },
	describe: ({ plugin, name }) => `Let the plugin ${plugin} read the key ${name}`,
});
