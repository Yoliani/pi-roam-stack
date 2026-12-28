# Connections

Gmail, Google Drive, Notion and other services for Pi's agents. Each account belongs to you alone unless you share it, and you decide what agents may do with it: Allow, Ask first or Never.

**This is a copy of [matthias/pi-roam-connections](https://github.com/matthias/pi-roam-connections) by Matthias Platzer (MIT), taken at commit [`8868877`](https://github.com/matthias/pi-roam-connections/tree/8868877675720a740dc2cd2400f14b61bb0e9c57), version 0.1.2.** Nearly all of the code and of this text is his. [What was changed](#what-differs-from-the-original) is listed below. For the original and its updates, go there.

<img src="docs/connected.png" width="820" alt="The Connections page in a person's settings: two Gmail accounts and Notion only for them, and services to add">

It needs Pi Roam 1.12 or newer. Before you connect your mail, read [What this doesn't protect](#what-this-doesnt-protect) and [the review](docs/review.md).

## Services

| Service | What agents can do | At first | The original's author tried it with |
| --- | --- | --- | --- |
| **Gmail** | Search and read mail, write drafts, send | Reading asks first, drafts allowed, sending off | Real accounts |
| **Google Drive** | Search and read files | Asks first | Real accounts |
| **Notion** | Search, read, write and change pages | Asks first | Real accounts |
| **Cloudflare** | Look at domains, DNS, Workers, Pages and storage, and change them if you allow that at Cloudflare | Asks before everything, reading only | Not in the original |
| **X** | Search and read posts, publish a post | Reading asks first, posting off | A simulated service only |
| **LinkedIn** | Publish a post on your own profile | Posting off | A simulated service only |

This copy was tried with simulated services only. Gmail and Drive go through Google's own MCP servers. Agents can't delete, share or label anything there.

**Any other service with a public MCP server** can be added by search or by its address, such as Linear, Sentry or Stripe. Some only let in apps they know or that you register there.

## Connect your first account

1. While nothing is connected, press **Connect Gmail, Drive and more** under a new chat. Later, press ⌘K and choose **Connections**. It is also in your own settings and in a place's.
2. Press **Connect** beside a service and choose **Only me** or **Share with the team**.
3. The service's page opens. Allow the access there. Pi finishes by itself, also when you closed or reloaded its page.

### From the chat

<img src="docs/ask.png" width="820" alt="A card in the chat: your agent would like to use Gmail, with what it may do there at first, Not now and Connect Gmail">

When an agent needs a service that isn't connected here, or whose sign-in ended, it can show you a card. Press **Connect**, choose the account and who may use it, and sign in at the service. The agent waits and goes on by itself, also when you closed the page.

- **The agent only asks for the card.** It names a service from a fixed list, or one of yours that is signed out. It can't give an address, so no mail or web page can have it ask for a sign-in elsewhere. It sees nothing of the sign-in.
- **No new rights.** The account starts with the [first rules](#rules), so reading still asks. A sign-in renewed keeps its rules.
- **Only you get it:** whoever wrote the last message to that agent. When an agent, an automation or a plugin wrote last, there is no card.
- **One at a time**, at most three for one message of yours. After **Not now** there is no other until you write again.
- **Only me** needs a chat only you can open. The card says so when others can open this one.
- The list: Gmail, Google Drive, Notion, Linear, Canva, monday, Cloudflare, X and LinkedIn. Add any other service yourself.

### Google needs a client of your own

Google lets nobody in without a client, and Pi brings none. You make one once, for all Google accounts:

- **For your own account**, the short way is Google's [personal mode for a Desktop app](https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=desktop&isAgent=true). [Google says](https://developers.google.com/workspace/guides/configure-mcp-servers) such a client works only for your Google account, needs no verification and no consent screen, and turns the services on by itself.
- **For several people or accounts**, follow the three steps Pi shows: turn on the services in a Google project, create a client of the type **Desktop app**, download its file. The project also needs a consent screen. If that is **External** and still in **Testing**, [Google ends each sign-in after 7 days](https://developers.google.com/identity/protocols/oauth2#expiration), and only the test users you name can sign in.

Then give Pi the client's file. If Google only shows a client ID and a secret, paste this into the field beside **Choose file**, with your two values:

```json
{ "installed": { "client_id": "….apps.googleusercontent.com", "client_secret": "…" } }
```

Pi keeps it in its Secrets. Neither the personal mode nor any other sign-in was tried with this copy.

Pi asks Google for `gmail.readonly`, `gmail.drafts.create` and `drive.readonly`, and for `gmail.send` only once you switch sending on. **Disconnect** deletes the sign-in from Pi. To take the access back at Google as well, use your Google account's page for connected apps.

## Name a service with @

<img src="docs/at.png" width="820" alt="The @ list in the message box with gm typed: under Connections, the two Gmail accounts, each with Only for you">

Type `@` in the message box and part of a service's name or address. Under **Connections** stand the accounts that work in this chat, each with its logo and whose it is. Pick one, and the agent is told to use that account for this message, and no other of the same service.

- **It changes no rule and gives no right.** Where a rule says **Ask first**, Pi still asks. It is an instruction to the agent, not a lock: to keep it from an account, set its rules to **Never**.
- **What isn't listed doesn't work here:** your own accounts in a chat others can open, and those of other places. Before a chat has begun nobody knows who will be in it, so there your own are listed; the agent says so if one doesn't work.
- **Not connected yet:** type at least three letters, such as `@not` for Notion. The agent then gets you [a card to connect it](#from-the-chat) when it needs it.
- People, captains and guests stand above, under **People and agents**. Only they hear a message; a service hears nothing until the agent uses it.

## Personal and shared

<img src="docs/connect.png" width="820" alt="Connecting Google Drive: Only me, or Share with the team">

| | Personal: **Only me** | Shared: **Share with the team** |
| --- | --- | --- |
| Meant for | Your own mailbox, files and notes | Accounts of the team, such as office@ |
| Where agents use it | Only in chats that are yours alone | In every chat of the place you share it with |
| Who can have agents use it | You | Everyone with access to that place |
| Who answers the confirm dialog | Only you | Whoever is Editor or Admin in the chat that asks: those of the place, and anyone given that role in the chat alone |
| Who sees its rules and activity | Only you | Editors and Admins of the place |
| Sending mail | Off until you switch it on | Off until an Editor or Admin switches it on |
| Posting on X and LinkedIn | Off until you switch it on | Not possible |

**When someone joins your chat**, your personal accounts stop working there. The same goes for a chat someone else wrote in. Admins of the whole Pi can open every chat, so their access alone doesn't count, but a message by them does. Pi checks this on the server before every call and again after an approval, and refuses when it can't tell. Chats that agents start without a person of their own can't use personal accounts.

You can share a personal account later and take it back; that ends the others' use at once. When a person is removed from Pi, their personal sign-ins are deleted. In a Pi with only one person nothing has to be made private.

A service can have several accounts, each with its own sign-in, rules and activity. Agents read from the default one unless they name another. For drafts and sending they must name the account.

## Rules

<img src="docs/rules.png" width="820" alt="The rules of a Gmail account: read mail and send mail after asking, write drafts allowed">

- **Gmail and Drive** have one rule per kind of action. Reading starts as **Ask first**, drafts in Gmail as **Allow**. Sending starts as **Never** and can only be set to **Ask first**. Deleting and sharing aren't possible, whatever a rule says.
- **Reading asks a lot:** a search and ten mails are eleven questions. If that is too much for an account, open the service in **Connections** and set **Read mail** or **Read files** to **Allow** there. The other accounts keep their rule. Before you do, read [what this doesn't protect](#what-this-doesnt-protect).
- **Every tool of an added service** starts with **Ask first**. **Allow** can be chosen only for tools the service marks as read-only; Pi can't check that mark. When a tool's description, inputs or marks change, an allowed tool goes back to asking.
- No model takes part in the decision, a missing rule means no, and so does anything that goes wrong before the call goes out.

**Latest**, on the service's page, lists the calls: when, who, in which chat, which action, the rule and how it ended. It never keeps what was in a call or an answer. An account keeps about its last 500 lines. Lines older than 90 days go with the next call.

## The confirm dialog

Where a rule says **Ask first**, the agent stops and Pi shows what it is about to do, in the chat and in the Inbox. Nothing goes out until somebody answers.

- The heading says what will happen. Below it stand the service, the account and, for an added service, its server.
- Everything that goes out is listed field by field. **Show details** has the exact call.
- **A search** shows its search words. **A mail or file** shows its subject or name, sender and date, as Google gave them in an earlier answer in the same chat. Without one the dialog says that it only has the ID.
- For each read it says what your agent then sees. A search in Drive also gives it pieces of the files' text, up to 5,000 characters of each.
- **Allow once** counts for this one call. **Don't allow** stops it, and the agent is told.

<img src="docs/read.png" width="820" alt="The question before a conversation is read: its subject, sender and date, what the agent sees, and where to change the rule">

**Google may ask a question too**, for example before an agent reads mail from outside your organization. The card says that it comes from Google. Some of its answers last: **Always** is kept at Google, not in Pi. When Google holds results back, you and the agent are told.

## Send mail

<img src="docs/send.png" width="820" alt="The confirm dialog for a mail, with recipients, subject and the whole text">

Open Gmail in **Connections** and set **Send mail** to **Ask first** for the account that may send. Google then asks you once more, for `gmail.send`, the narrowest permission that sends. Set back to **Never**, Pi stops at once; the next **Reconnect** also gives the permission up.

- The card shows the whole mail as plain text, never shortened, and the attachments' names, not what is in them. **Send** counts for exactly this mail, once.
- Agents can send a new mail, answer in a conversation, or send a draft. Pi reads a draft for the card and again right before it goes out. When it changed, nothing is sent.
- Pi refuses what the card couldn't show: HTML or a signature given by the agent, invisible characters, drafts with pictures or unusual formatting, mails over about 20,000 characters.
- When sending breaks off, Pi says that it is unclear and points to Gmail's Sent folder. It never sends that mail again by itself.
- Sharing an account switches sending off.

## Cloudflare

<img src="docs/cloudflare.png" width="820" alt="The confirm dialog for Cloudflare: Run code on your Cloudflare account, the whole code that adds a DNS record, and what such code can do">

Pi uses [Cloudflare's own MCP server](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/), the one Cloudflare recommends. Agents work there by writing code that Cloudflare runs against its API, so one tool, `execute`, can do anything your sign-in allows.

- **You see the whole code, unfolded, before each run.** Pi doesn't judge what it does. If you don't understand it, don't allow it: ask the agent to explain it or to write it simpler.
- **`execute` can't be set to Allow.** Only **Ask first** and **Never** are there for it, also if Cloudflare marked it as read-only one day.
- **Every other tool asks too.** Allow can be chosen for the few that Cloudflare marks as read-only. Its documentation search isn't one of them, so it keeps asking.
- **Pi asks for reading only:** your user and accounts, domains and their DNS records, statistics, and Workers, Pages, D1, R2 and KV by name and settings. Not for code, the contents of databases and storage, or logs. A Worker's settings can include its plain-text variables.
- **What counts is what you choose at Cloudflare.** On its pages you pick the accounts and can take permissions away or add some. **Full access** lets agents change and delete live sites, each time after your yes.
- **When a permission is missing**, the agent tells you which. To add it, sign in again under **Connections** and choose it at Cloudflare. Pi asks for the same short list each time, so choose any others again then.
- Cloudflare says its server refuses to buy anything, such as domains or plans, and that it [records which tools are used](https://github.com/cloudflare/mcp/blob/main/TELEMETRY.md), not the code or the answers.
- **Disconnect** deletes the sign-in from Pi. To take the access back at Cloudflare too, use [its page for authorized apps](https://dash.cloudflare.com/?to=/profile/access-management/authorization).

No real Cloudflare account was used to build this: it follows Cloudflare's documentation and the server's public code.

## Add a service

Press **Add a service** and search, or give the address of an MCP server. Pi looks at the server and shows its real address, where the entry comes from and what sign-in it takes. Only then can it be added.

- The search goes to [integrations.sh](https://integrations.sh), a public directory, which sees your words and your Pi's address. Pi asks it only while someone searches or looks at a result, and doesn't check its entries.
- Pi connects over https to public addresses only. It refuses private networks, also when a public name points there, and redirects to another host.
- Keys and sign-ins are kept in Pi's Secrets and go to that server alone, or to the sign-in page's own server.
- An app of your own gets the return address `http://127.0.0.1:21837/callback`. If your browser is on another computer than Pi, that last page doesn't load; paste its address into Pi.
- Logos come with the plugin, so nobody learns which services you use.
- A service may ask a person something while its call is out. That call waits up to 15 minutes and doesn't survive a restart of Pi.
- Not supported: services with only an API or a command-line tool.

**Connector packs** are data files that give a service its words on the card, a view of its results and skills for agents. They can make rules stricter, never looser, and can't hide a field. Notion, Cloudflare, X, LinkedIn, Gmail and Drive have one. [How to write one](docs/connector-packs.md).

**X** and **LinkedIn** need an app of your own there, and X charges for reading too. Before each post you see its text and its length. LinkedIn ends the sign-in after 60 days.

## What this doesn't protect

- **Agents with a command line can get around all of this.** They run commands as you, and such a command can read Pi's stored data and the vault's key beside it, so also the saved sign-ins. The macOS Keychain doesn't change that. The rules hold for the tools of this plugin.
- **A mail or file can carry instructions for your agent.** Agents are told to treat such text as data. That lowers the risk; it doesn't rule it out. Once you set reading to Allow, nobody looks at what is read, and an agent that also has a command line, a browser or another service set to Allow can carry what it read out of Pi. Leave reading at **Ask first** where that matters, or use mail in chats whose agents have few other tools.
- What an agent read stands in the chat, and goes to the model's provider.
- Admins of the whole Pi can open every chat. Mail shown in a chat stays visible to whoever joins it later.
- A plugin runs with access to all of your Pi's data, this one too.

[The review](docs/review.md) says where sign-ins are kept, every address Pi talks to, and where in the code each check is.

## Beside Pi's MCP servers and Secrets

| | Connections | [Pi's MCP servers](https://pi.dev/roam) | [Secrets](../pi-roam-secrets/README.md) |
| --- | --- | --- | --- |
| For | Services with an account of yours | Any MCP server, also programs on your machine and private networks | API keys for commands |
| Whose | Yours alone, or a place's | The place's: every agent there uses it | The Pi owner's |
| What agents may do | A rule for each tool, a confirm dialog | Every tool of the server | What the command does with the key |
| A log of calls | Yes | No | When a key was last used |

Use Secrets for a key a command needs, Pi's MCP servers for a tool without risk or on your own network, and Connections where a question before a call matters.

## What differs from the original

- **Names, so both can run in one Pi:** the plugin is `edgardo.connections`, its tools begin with `mcp__edgardo_`, and its page is a section of its own in the settings. With both installed there are two entries called Connections. Nothing moves from one to the other.
- **The return address** has port 21837 instead of 21847, because two programs can't listen on one port. Services compare the address letter by letter, so an app you registered for the original needs this one added.
- **Reading asks first.** In the original, agents read mail and files without a question from the start. The question here also says which mail or file it is about, what the agent then sees, and where to change the rule.
- **gSales was taken out**, and with it all that only it used: services at an address of your own, with a key from their pack. So private networks are never reached, without exception.
- **An agent can ask you to connect a service**, with a card in the chat, and **`@` lists your connected services**.
- **Cloudflare** is a ready service, with a pack of its own.
- **Spanish** beside English and German, also in the connector packs.
- **Three fixes**, each with a test: sending set to Never counts until the mail goes out; a service's own question shows where links go and unseen characters; Drive's text is named as data too.
- **Left out:** taking over the sign-ins of versions before accounts (they lie under the original's name, so there can be none here), and the original's release tools, website and pictures.

Everything else is as it was, its rules at least as strict. [What we found and left as it is](docs/review.md#left-as-it-is).

## For other plugins

Server code of another plugin reaches a service through `Calls` (`edgardo-connections/contract`), by the same rules, questions and log:

```ts
const calls = self.get(Calls, { connections });
const by = { who: "server", id: "", session, limits: { read: "allow", draft: "ask" } } as const;
const round = await calls.call({ by, call: { service: "gmail", tool: "search_threads", arguments: { query } } }, ctx);
```

- Only shared accounts can be reached. Without an `account`, reading uses the default and everything else is refused.
- Check first that whoever you act for may use this connections thing. `Calls` can't know.
- `limits` can only narrow the rules; a kind it doesn't name is refused. The kind of every added service's tool is `tool`.
- `complete` has the result, `refused` says why nothing was done. `unclear` means nobody knows whether a mail went out: never send it again without asking a person.
- `ask` means a person has to allow it: raise a `ConsentRequest` (`edgardo-connections/requests`) with the service, the account's name as `account`, the tool, arguments, `line` and the round's `card`, `mail` and `about`, then send the same call with `line` and the request's id as `approval`.
- `input` means the service asks something: send the same call with `line` and `answers`, or without `answers` when nobody answered.

## Development

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
npm run packs
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
```

The tests use a fake Google, a fake directory and fake servers (`test/fake-google.ts`, `test/fake-web.ts`), and fail at any other address. `packs` writes `packs/files.ts` after a change in a pack's folder. `scripts/logos.mjs` fetches the logos again; it is run by hand.

| File | What is in it |
| --- | --- |
| `rules.ts` | What agents may do, what an account starts with, and the one place that decides it |
| `about.ts`, `server/known.ts` | Which mail or file a question is about |
| `server/calls.ts` | The one way a call reaches a service |
| `server/alone.ts`, `worker/authors.ts` | Whose chat it is, and who wrote in it |
| `server/book.ts`, `server/secret.ts`, `server/log.ts` | The accounts, their sign-ins in Pi's Secrets, the log |
| `server/google.ts`, `server/come-back.ts`, `server/oauth.ts`, `server/own-app.ts` | Signing in |
| `server/net.ts` | The way out to addresses others wrote |
| `server/mcp.ts`, `server/added.ts`, `server/rest.ts` | Calls to Google, to added services and to plain APIs |
| `server/packs.ts`, `packs/` | Connector packs |
| `mail.ts` | A mail as the card shows it, or no mail at all |
| `worker/tools.ts` | The agents' tools |
| `app-mention.ts`, `web/app-mention.tsx`, `worker/mention.ts` | A service named with `@`: the list, and what the agent reads |
| `connectable.ts`, `worker/connect.ts`, `web/connect-card.tsx` | An agent asks for a service: which ones, the tool, the card |
| `web/` | The pages and cards |

## License

[MIT](LICENSE), © 2026 Thru The Heart Creative GmbH - Matthias Platzer, and Edgardo Yoliani for the changes. Parts are adapted from Igor Warzocha's howaboua-agent-stuff, and the logos come from theSVG, gilbarbara/logos and Google's Material Symbols: [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES), whose paths are the original's, and [where each logo is from](web/logos/SOURCES.md). The logos and names of the services belong to their owners.
