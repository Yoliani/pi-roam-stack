# Secrets

Give your agents API keys without pasting them into a chat, and keep logins and notes for yourself. An agent asks for a key with a card; you paste it; its commands use it, and it never sees the value.

- **Asked with a card.** The agent says which key and why, in the chat and in your Inbox. You save it or decline.
- **Used, not seen.** A command gets the key in its environment. In its output the value shows as `[hidden NAME]`.
- **For the whole Pi or only some projects.** A card suggests the project you are in; outside one, you choose. If you keep that key for another project, it offers to use it here too.
- **On this device only**, unless you allow a key on another machine, each by itself.
- **Other plugins ask too.** One gets a key only if you allow that plugin for that key, and you can take it back.
- **Logins and notes** are private: agents and plugins aren't told of them, until you let agents use a login.
- **One list**: Secrets in the sidebar, ⌘K, or Settings under This Pi. Search, add, show, copy, change and delete.
- **Pi's own vault** keeps the values encrypted, in its file or in macOS Keychain. No other program is needed.

## What it protects from

It prevents accidents: a key in a chat, a log, a model's context or a file. **It is no lock against an agent that means to take a key it may use**: the agent decides what the command does with it. Agents on this device run as you and could also read Pi's own files, with your logins and notes.

**It is no replacement for your password manager.** It has no master password, fills in no page, reaches no phone and holds no passkeys. Keep your bank and your mail in a password manager.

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
| **Machines** | Your other machines, all off at first. Commands on one you allow can use the key, and that machine can read it |
| **Plugins that may read it** | The plugins that asked for it, all off at first. One you allow gets the value itself |
| **Replace value…** | A new value. The name, the places and the rest stay |
| **Delete key…** | After you confirm. If the key may have leaked, also revoke it where you got it |

- A name is an environment variable's, such as `REPLICATE_API_TOKEN`. It can't be changed; names the system uses, such as `PATH`, are refused.
- A value has 8 characters to 64 KB, and can have several lines, such as a private key. A shorter one couldn't be hidden reliably in a command's output. Spaces and line breaks at its ends are removed; a key of several lines keeps one line break at its end.
- Characters no one sees, such as a zero width space from a web page, are refused; the form removes them if you like.
- Two projects can have different keys of one name. In a session the nearest one counts: its project's before one for everywhere.
- Only the owner of the Pi sees the list and can save. The server checks it at every call.

## Your logins and notes

| On a login's or a note's page | |
| --- | --- |
| **Show**, **Copy** | Each part by itself. Website and user name show for 30 seconds as the page opens |
| **Let agents use it…** | For a login only. You choose its name for commands, such as `SHOP_ADMIN`, and where: everywhere or only in chosen projects |
| **Machines** | As for a key, once agents may use the login |
| **Make private again** | Agents no longer know it. Its name, projects and machines are deleted |
| **Change…** | The present password isn't loaded; an empty field keeps it. **Generate a password** makes one of 12 to 64 characters |
| **Delete…** | After you confirm. Your account on the website stays |

- **A title isn't encrypted**, so put nothing secret in it. Everything else of a login or a note is. So search finds titles, and not websites, user names or notes.
- A command with a login gets `SHOP_ADMIN_USERNAME`, `SHOP_ADMIN_PASSWORD` and, if there is a website, `SHOP_ADMIN_URL`. Never its note.
- The password is hidden in the output. One shorter than 8 characters can't be hidden reliably: you can keep it, but not give it to agents. A user name is hidden from 8 characters on, spaces not counted; the website isn't.
- A command with a login can do what you can do on that site. Prefer a key with few rights, or an account made for the agent.
- A note has up to 50,000 characters, or 64 KB. Notes are never for agents, and plugins get neither notes nor logins.

## For agents

Three tools, each with a switch in a place's Settings:

| Tool | What it does |
| --- | --- |
| `edgardo__secrets__tools__list` | Names and purposes of the keys this session may use, and of the logins you allowed, with the variables they give. Never a value |
| `edgardo__secrets__tools__request` | Asks the owner for one key with a card |
| `edgardo__secrets__tools__run` | Runs a command with the keys and logins it names, where the agent's shell runs |

No tool answers, changes or deletes a value. `run` runs nothing where "Run commands" is off in Coding tools. Agents also get the usual `make`, `config` and `switch` for these switches; those need Admin, which a session's own agents don't have.

A program's arguments are visible to other users of a machine, so agents are told to hand a key over on standard input:

```sh
printf 'Authorization: Bearer %s' "$DEMO_KEY" | curl -sS -H @- https://api.example.com/me
```

## For other plugins

A plugin's server code can ask for one of the owner's keys. Copy [`contract.server.ts`](contract.server.ts) into your plugin, as `secrets.ts` for example. It needs only Pi Roam's API, and your plugin loads without Secrets too.

```ts
// server.ts
import { type Context, defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { secretsReader } from "./secrets.ts";

export default defineFacet((host, self) => {
	const keys = secretsReader(self); // once, in the setup

	/** Called each time the forecast is needed. */
	async function forecast(workspace: WorkspaceId, context: Context) {
		const wish = { name: "OPENWEATHER_API_KEY", why: "Shows the weather on your Home", workspace };
		const key = await keys.read(wish, context);
		if (key !== undefined) return fetchForecast(key);
		await keys.request(wish, context); // "asked", "allowed" or "declined"
		return undefined; // the next call reads again
	}
	// …
});
```

- `read` answers the value, or `undefined` if there is no such key or you aren't allowed: it doesn't say which.
- `request` puts a card into the owner's Inbox. Asking again while it waits adds none. After a no, in whichever project, or once the owner took it back, it answers `declined`; they can still allow you on the key's page.
- `workspace` is the project your plugin acts for, or a place or session in it. Without it only a key for everywhere counts.
- Use the value at once and keep it nowhere: not in state, a table, a log or an error. Read it again next time, so that taking it back works.
- Both throw if Secrets isn't running (after 10 seconds, while it starts) or the name can't name a key.
- Server code only. Don't hand the value to a page or a worker.

**This keeps order; it is no lock.** Pi tells Secrets which plugin asks, so a plugin can't give another's name. But every installed plugin runs with full access to this Pi and could take a key without asking. A permission belongs to the plugin's name: a different plugin installed later under that name has it. [More](docs/threat-model.md#plugins-that-ask-for-a-key).

## Limits

- No one-time codes, no import from a password manager, no filling in on a page, no sharing with other people, and no passkeys.
- A password can be changed but not emptied: delete the login and add it again.
- Once 0.2.0 ran, 0.1.2 can't open its data any more.
- A command's output comes once it has ended, its last 2,000 lines or 50,000 characters, and without a file with the rest. It has 5 minutes, or up to an hour if the agent says so.
- Values are hidden in the output of `run` only: not in a file it wrote and another tool reads, and not in terminals. [What is recognised](docs/threat-model.md#hiding-values-in-output).
- The field for a value or a password shows dots but isn't a password field, so that browsers don't offer to remember it. A screen reader may say aloud what you type there, and other programs that may read the screen can too.
- Plugins' cards that were open before the update to this version aren't tied together until the plugin asks again: if you decline one, its others for that key can still be allowed until then. After you take a permission back they stay in the Inbox, but can only be declined.
- If a key, login or note was changed in another tab meanwhile, what you do in this one isn't done: you see how it is now first, and what you typed stays.
- Nothing more can be allowed on a page before all it would touch is there: the projects, the machines and, for a key, the plugins. Projects and machines can be taken back all the same. A plugin can be taken back once the plugins are there: if they can't be read, the page says so; press **Try again** first, or delete the key.
- While your projects can't be listed, a new password can't be saved for a login that agents may use. The form doesn't say why. Its other fields can be saved.
- Conversations of [Agent harnesses](../pi-roam-harnesses/README.md) and Antigravity's own agent work with their own tools, so they can't use these keys.
- A backup holds the values encrypted, without the vault's key: keep Pi's recovery key.
- With the plugin off, the keys stay in the vault and nothing uses them.

## Development

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]...
```

The tests use invented values and throwaway Pis, and search everything those Pis stored for a key, a password, a user name, a website or a note. One reaches a second machine through Pi's remote protocol, without SSH in between; another loads two small plugins that ask for keys (`test/reader`). `shots` takes pictures of the main screens in light and dark, on a desktop in English and a phone in Spanish.

```text
docs/threat-model.md  who can read a value; the code is held to it
server.ts        who is let in: the owner, a session's agents; and running a command for them
store.ts         a row per key without its value
item-store.ts    a row per login and note with its title, in a table of its own
values.ts        the values, in Pi's vault
reach.ts         which keys a session may use
contract.server.ts, readers.ts  other plugins: what they copy, and who may read what
run.ts, hide.ts  a command with keys in its environment; hiding them in its output
tools.ts, worker.ts  the agents' tools; a value never comes this far
own.ts, contract.ts, rules.ts  what the parts say to each other; names and lengths
web.tsx          the sidebar's row, ⌘K, Settings, the card and the switches
key-list, add-key, key-page, shown-value, places, machines, plugin-uses, value-field  the list and a key's page
changed, uses    what a form says when something changed elsewhere, and who gets a key
item-form, item-page, login-agents, password-field, generator, cover  logins and notes
request-card.tsx, plugin-card.tsx  an agent's card and a plugin's
```

## License

[MIT](LICENSE). A new implementation of [Secrets](https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins/tree/main/fnox-secrets) by T3 Venture Labs, which keeps its keys with the program fnox.
