# Connector packs

> From [matthias/pi-roam-connections](https://github.com/matthias/pi-roam-connections/blob/8868877/docs/connector-packs.md), with this copy's paths and Spanish words. The key `tech.wizards.connections` in a `plugin.json` stays: it is the name of the format, so a pack without Spanish words works in both plugins.

A connector pack makes a connected service better to work with: words for the approval card, a view for results, and skills that tell agents how to do good work there. It is a folder of data. It holds no script and no HTML.

Without a pack a service works too: its card shows every field under a spoken name.

| Part | State |
| --- | --- |
| Packs for MCP services, built into Connections | Built |
| Packs from another plugin, through `Packs` | Built, tested with files only, no such plugin exists yet |
| Actions for a REST API, without an MCP server or beside one | Built |
| An agent in Pi writes a pack and a person adds it in the settings | **Not built**, planned below |

## The folder

```
notion/
  plugin.json                    name, version, links, prompts
  mcp.json                       the server the pack is for
  actions.json                   calls to a REST API, instead of mcp.json or beside it
  cards.json                     approval cards and result views (optional)
  skills/notion-pages/SKILL.md   what an agent should know (optional, several)
  LICENSE                        (optional)
```

Any other file makes Pi refuse the pack. `plugin.json` and `mcp.json` follow the open format of [agent-plugins.org](https://agent-plugins.org), skills the [Agent Skills](https://agentskills.io) format. `cards.json` and `actions.json` are ours; what other clients do with it is untested.

### plugin.json

```json
{
	"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
	"name": "notion",
	"version": "1.0.0",
	"description": "Searches, reads, writes and changes pages in Notion.",
	"extensions": {
		"tech.wizards.connections": {
			"links": ["www.notion.so"],
			"prompts": [{ "en": "Read our last three client meeting notes and write …", "de": "Lies unsere …" }]
		}
	}
}
```

- `name`: lowercase words with hyphens.
- `line`: what the service is for, in a few words, such as "Search, read and post". For a service that Pi offers through its pack, it stands on the first page (optional).
- `links`: the exact hosts a result may link to. A link to any other host isn't shown.
- `prompts`: up to 5, shown on the service's page. Real work a person would hand over, not something done with a click.

- `notes`: up to 4 lines a person should read before they connect, such as what the service costs.
- `app`: for a service that only lets in apps a person registers there (optional).

```json
"app": {
	"console": "https://developer.example.com/apps",
	"steps": [{ "en": "Create an app of the type Native App", "de": "Leg eine App vom Typ Native App an" }],
	"secret": "none",
	"scopes": ["notes.read", "offline.access"]
}
```

| Key | Does |
| --- | --- |
| `console` | The page where a person registers the app |
| `steps` | Up to 8, what to choose there. The return address stands under them by itself |
| `secret` | `none`, `optional` or `needed`: whether the service gives the app a client secret |
| `scopes` | What Pi asks for when the person signs in |
| `sendScopes` | What sending needs beyond them. Pi asks for it only when the person switches sending on, with a second sign-in |
| `authorize`, `token`, `pkce` | Only without `mcp.json`: the addresses of the service's OAuth 2.0, and whether it knows PKCE. An MCP server says so itself |

Without a pack Pi finds out by itself that a service wants an app, and shows the page without steps.

Words for people are `{ "en": "…", "de": "…", "es": "…" }`; only `en` is needed. `es` is this copy's: the original refuses a pack with it.

### mcp.json

```json
{ "mcpServers": { "notion": { "type": "streamable-http", "url": "https://mcp.notion.com/mcp" } } }
```

The pack is used for every connected service on the same host. For Gmail and Google Drive, which are built in, only its skills and prompts count. It doesn't add the service: a person does that. With `app` in `plugin.json` the service shows among those to add, and Pi always uses the address here, whatever address on that host the person typed.

### cards.json

```json
{
	"version": 1,
	"actions": {
		"notion-create-pages": {
			"title": { "en": "Create pages in Notion" },
			"names": ["properties.title"],
			"fields": [
				{ "path": "pages", "label": { "en": "Pages" } },
				{ "path": "pages.content", "label": { "en": "Content" }, "as": "markdown" }
			],
			"result": {
				"view": "list",
				"heading": { "en": "Created in Notion" },
				"items": "pages",
				"title": "properties.title",
				"link": "url"
			}
		}
	}
}
```

The key is the tool's name as the service lists it. For each:

| Key | Does |
| --- | --- |
| `title` | The card's heading: what will happen, with the service's name in it (without it, Pi puts the name in front) |
| `names` | Where a thing's own name is, the first that is there. Used for lists and the answered card |
| `fields` | Labels and order. `path` goes through lists without numbers: `pages.content` is the content of every page |
| `fields[].as` | `markdown`, `date`, `link` and the others in `As` in `pack.ts` |
| `fields[].values` | Words for fixed values; the value itself stays beside them |
| `fields[].minor` | `true` for a field nobody decides by, such as a sort order: it stands in one small line under the others |
| `facts` | Up to 5 short lines under the fields. Each reads the text at `path`: `count` (`characters`, or `x` as X counts them) with `max` says how long it is; `words` stand as they are, `withLink` instead of them when the text has a link in it |
| `rule` | `ask`: nobody can set the tool to Allow. `never`: agents don't get it |
| `result.view` | `page`, `list`, `table` or `record` |
| `result.items` | The list in the answer. Leave it out when the answer is the one thing |
| `result.title`, `link`, `text`, `fields` | Paths in one item. Of several fields with the same label the first that is there shows |
| `result.fields[].as`, `values` | As in `fields`; `number` and `amount` are written the reader's way. `values` shows the words instead of the value |
| `result.inside` | The element of `text` that holds the text itself, when the service wraps it |

A result view needs an answer in JSON. When the answer has another shape than the pack thinks, nothing is shown and the agent still gets it whole.

### SKILL.md

Frontmatter with `name` (the same as its folder) and `description` (what it is for and when to read it), then the text, up to 20,000 characters. Agents see the description while the service can be used in their chat and read the text when they need it. Write what the tools' own descriptions don't say: what to look up first, where things belong, what a good result has, what goes wrong.

## Limits

Pi enforces these; tests are in `test/packs.test.ts` and `test/given.test.tsx`.

- A pack can make rules stricter, never looser. A new action starts with **Ask first**.
- It can name, order and format fields, not leave one out. A field it doesn't know is shown.
- The service, the account, the address and **Show details**, the exact call, are drawn by Connections.
- Pictures from elsewhere are never loaded, links show their address, invisible characters are made visible, and Markdown that would hide a word is shown as plain text.
- When a pack changes what it says about an action, an earlier **Allow** for that action no longer counts.
- A pack sees no key, no sign-in and no call. What a result shows stays in the chat; Activity never has it.
- A broken pack is left out and reported. Connections' own packs come before others for the same server or name.

What they don't cover:

- A pack's words can be wrong: a heading can say less than the tool does. Use packs only from people you trust, and look at **Show details** when in doubt.
- A skill is text agents follow. It can't lift a rule, but it can give bad advice.
- An agent that may run commands on this computer can change Pi itself, and these limits with it.

## Make one

1. Connect the service in a test Pi, never with a real account first. Look at its tools and at what they answer.
2. Copy `packs/notion` and change it. Start with the two or three actions people meet most.
3. Run `npm run packs`, which writes the folders into `packs/files.ts`, then `npm run check` and `npm test`.
4. Let an agent do a real task with it. Read every card: is it clear what will happen, without the details?

From another plugin's server code, give the files as text:

```ts
import { Packs } from "edgardo-connections/contract.server";

self.contribute(Packs, [{ "plugin.json": "…", "mcp.json": "…", "cards.json": "…" }]);
```

## Actions for a REST API

For a service with an API but no MCP server, or whose server lacks an action. `actions.json` beside `cards.json` describes calls, as data; Pi's server makes them. Then `mcp.json` can be left out. With both, they are for the same host.

```json
{
	"version": 1,
	"server": { "path": "/api", "key": { "name": "Authorization", "before": "" }, "onlyReads": true, "check": "list-taxes" },
	"actions": {
		"list-invoices": {
			"group": "read",
			"method": "GET",
			"path": "/invoices",
			"title": "List invoices",
			"description": "Lists invoices, 30 per page.",
			"inputs": {
				"state": {
					"in": "query",
					"name": "filter[]",
					"type": "string",
					"description": "Which ones",
					"values": { "open": "0", "paid": "1" },
					"as": "status_id is {value}"
				},
				"page": { "in": "query", "type": "integer", "description": "The page, from 1", "min": 1 }
			},
			"answer": { "items": "items", "total": "total", "fields": ["id", "date", "amount"], "link": "/invoices/{id}" }
		}
	}
}
```

| Part | What it says |
|---|---|
| `server.url` or `server.path` | One fixed address, or the API's path where everybody has an address of their own. The person then types theirs. |
| `server.key` | The header the key goes in, and what stands before it there. Left out: no key. |
| `server.onlyReads` | The key may do more than Pi does with it. Nothing but `GET` ever goes out, and the connect page says so. |
| `server.check` | A reading action without required inputs. It runs while connecting, so a wrong key shows at once. |
| `server.me` | Where the service says who signed in: a `path` to `GET` and the `field` with the ID. `{me}` in an action's fixed `body` becomes that ID; a `{me}` in an input stays text. Pi also asks it while connecting. |
| `server.accept`, `server.headers` | The `Accept` header, and fixed ones such as a version. |
| `group` | `read`, `write`, `send` (goes out to others) or `delete`. |
| `inputs` | Each goes `in` the `path`, the `query` or the `body`, under `name`, with its type, limits (`min`, `max`, `date`, `values`, `count`) what stands around it (`as`) and how the service wants a text written (`format`: `linkedin` for its "little text"). |
| `query`, `body` | What always goes along. |
| `answer` | What is passed on: the list (`items`), how many there are (`total`), where the one thing is (`thing`), what stands in a header instead (`headers`, such as `{ "id": "x-restli-id" }`), the names to keep (`fields`) and its page (`link`, a path at the service or a whole https address), which becomes `url`. |

What holds, whatever a pack says:

- `GET` reads, and only `GET` does. `write` asks each time. `send` is off until the person switches it on, then asks each time, and works only from a personal account, never from a shared one. `delete` never runs.
- A call goes to the one host the person confirmed, over https. Redirects aren't followed. Nobody but Pi's server sees the key.
- Inputs are checked before anything goes out. They can't change the host, leave the path or add a header, and one the pack doesn't name is refused.
- A private address (10.x, 172.16–31.x, 192.168.x, 100.64–127.x, fd…) works only for a service with an address of one's own, and only after the person confirmed that very host. This computer itself and link-local addresses never work. The server needs a certificate Pi's computer trusts.
- An answer has at most 2 MB, passes on 100 things and 200,000 characters. Beyond that the agent is told to ask for less.
- When a call that changes something breaks off, the agent hears that nobody knows whether it went through, and not to repeat it.

Cards, results, rules, sharing and Activity work as for any other service.

**WordPress** has an official [MCP adapter](https://wordpress.org/plugins/mcp-adapter/). With it a site is an ordinary MCP service, and a pack for it needs no actions. Its address differs per site, and a pack with `mcp.json` names fixed hosts, so this still needs a way to match by the person's own site.

## Planned: a pack written by an agent (not built)

1. The agent reads this page and the service's documentation, and writes the folder.
2. Pi checks it as above and shows a person what it does: the server, each action with its rule, the prompts and the whole skill text.
3. The person adds it, for themselves or for a place. Until then nothing uses it. A change is shown and confirmed again.
