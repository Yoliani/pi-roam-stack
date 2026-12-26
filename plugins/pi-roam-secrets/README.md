# Secrets

Give your agents API keys without pasting them into a chat. An agent asks with a card; you paste the key; its commands use it, and it never sees the value.

- **Asked with a card.** The agent says which key and why, in the chat and in your Inbox. You save it or decline.
- **Used, not seen.** A command gets the key in its environment. In its output the value shows as `[hidden NAME]`.
- **For the whole Pi or only some projects.** A card suggests the project you are in. If you keep that key for another project, it offers to use it here too.
- **On this device only**, unless you allow a key on other machines.
- **One list**: ⌘K, "Secrets", or Settings under This Pi. Add, show, copy, replace and delete.
- **Pi's own vault** keeps the values encrypted, in its file or in macOS Keychain. No other program is needed.

## What it protects from

It prevents accidents: a key in a chat, a log, a model's context or a file. **It is no lock against an agent that means to take a key it may use**: the agent decides what the command does with it. Agents on this device run as you and could also read Pi's own files.

[The threat model](docs/threat-model.md) says who can read a value, where one is and isn't, and what only a real lock would prevent. In short:

- Give agents keys with few rights and a spending limit.
- Keep a key to the projects that need it.
- Whoever can write in a session can have its agent use the keys it may use. Switch the tools off in places you share: Settings of the place, Secrets.

## Your keys

| On a key's page | |
| --- | --- |
| **Show** | Shows the value for 30 seconds, less if you leave the page or the tab |
| **Copy** | Puts it on the clipboard without showing it. Clipboard managers keep what is copied |
| **Where agents may use it** | Everywhere, or only in chosen projects and what is in them |
| **Also on other machines** | Off at first. Commands on an SSH host or a Radius machine can then use it, and that machine can read it |
| **Replace value…** | A new value. The name, the places and the rest stay |
| **Delete key…** | After you confirm. If the key may have leaked, also revoke it where you got it |

- A name is an environment variable's, such as `REPLICATE_API_TOKEN`. It can't be changed; names the system uses, such as `PATH`, are refused.
- A value has 4 characters to 64 KB, and can have several lines, such as a private key. Spaces and line breaks at its ends are removed; a key of several lines keeps one line break at its end.
- Two projects can have different keys of one name. In a session the nearest one counts: its project's before one for everywhere.
- Only the owner of the Pi sees the list and can save. The server checks it at every call.

## For agents

Three tools, each with a switch in a place's Settings:

| Tool | What it does |
| --- | --- |
| `edgardo__secrets__tools__list` | Names and purposes of the keys this session may use. Never a value |
| `edgardo__secrets__tools__request` | Asks the owner for one key with a card |
| `edgardo__secrets__tools__run` | Runs a command with the keys it names, where the agent's shell runs |

No tool answers, changes or deletes a value. Agents also get the usual `make`, `config` and `switch` for these switches; those need Admin, which a session's own agents don't have.

A program's arguments are visible to other users of a machine, so agents are told to hand a key over on standard input:

```sh
printf 'Authorization: Bearer %s' "$DEMO_KEY" | curl -sS -H @- https://api.example.com/me
```

## Limits

- A command's output comes once it has ended, its last 2,000 lines or 50,000 characters, and without a file with the rest. It has 5 minutes, or up to an hour if the agent says so.
- Values are hidden in the output of `run` only: not in a file it wrote and another tool reads, and not in terminals. [What is recognised](docs/threat-model.md#hiding-values-in-output).
- The field for a value shows dots but isn't a password field, so that browsers don't offer to remember the key. A screen reader may say aloud what you type there.
- Conversations of [Agent harnesses](../pi-roam-harnesses/README.md) and Antigravity's own agent work with their own tools, so they can't use these keys.
- This plugin offers other plugins no way to a key, though it can't keep a harmful one out. A backup holds the values encrypted, without the vault's key: keep Pi's recovery key.
- With the plugin off, the keys stay in the vault and nothing uses them.

## Development

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]
```

The tests use invented keys and throwaway Pis, and search everything those Pis stored for a value. One reaches a second machine through Pi's remote protocol, without SSH in between. `shots` takes pictures of the main screens in light and dark, on a desktop in English and a phone in Spanish.

```text
docs/threat-model.md  who can read a value; the code is held to it
server.ts        who is let in: the owner, a session's agents; and running a command for them
store.ts         a row per key without its value, and Pi's vault for the values
reach.ts         which keys a session may use
run.ts, hide.ts  a command with keys in its environment; hiding them in its output
tools.ts, worker.ts  the agents' tools; a value never comes this far
own.ts, contract.ts, rules.ts  what the parts say to each other; names and lengths
web.tsx          ⌘K, Settings, the card and the switches
key-list, add-key, key-page, shown-value, places, value-field  the list and a key's page
request-card.tsx an agent's card
```

## License

[MIT](LICENSE). A new implementation of [Secrets](https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins/tree/main/fnox-secrets) by T3 Venture Labs, which keeps its keys with the program fnox.
