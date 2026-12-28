# Review

What was found while copying the code, on 2026-12-27, by reading all of its server, worker and page code and by its tests. Lines are this copy's at version 0.1.0. No real account, sign-in or service was used, so what Google, Notion, X or LinkedIn really answer wasn't seen.

**In one sentence:** the rules are checked on the server, in one place, before every call, and nothing found lets an agent past them through the plugin's own tools. Who has a command line on this computer, though, needs no plugin to get at the sign-ins.

## Where sign-ins and keys are, and who can read them

- **Kept in Pi's Secrets**, encrypted with AES-256-GCM: Google's tokens and client, other services' tokens, keys and apps (`server/sign-ins.ts:116`, `server/secret.ts:60`). Each is bound to a thing: a place's connections, or the one thing all personal accounts share (`server/secret.ts:22`).
- **In the plugin's tables, in the clear:** each account's address or name, its server, its rules, and an opaque ticket for its secret (`server/book.ts:42`). Also the log.
- **In memory, in the clear:** the tokens in use, in Pi's server (`server/account.ts:106`).
- **Not on the page, in a chat or a worker.** The page types a key or client file and hands it to Pi's own sign-in as a secret answer (`web/use-connect.ts`). No state or method gives one back.
- **Who can read them:** Pi's server, so every installed plugin with server code. And any program run as you, an agent's command included: Pi's data and the vault's key lie beside each other. With macOS Keychain, such a program can ask for the key too.
- **Other people in this Pi** don't get your personal accounts listed, not even as Admins (`server.ts:185`, `test/people.test.ts`).
- **Disconnect** deletes the secret here. It doesn't tell Google: take the access back there too.

## Every address it talks to, and when

| Address | When | What it learns |
| --- | --- | --- |
| `accounts.google.com` | Your browser, when you sign in | Your client's ID, the permissions asked for |
| `oauth2.googleapis.com` | Finishing a sign-in; renewing it about hourly while in use | The client's ID and secret |
| `gmail.googleapis.com`, `www.googleapis.com` | Whose account it is: at a sign-in, and before each mail for its sender | The token |
| `gmailmcp.googleapis.com`, `drivemcp.googleapis.com` | The list of tools, once an account is opened after a start; then each call | The token, what the agent asked |
| An added service's server | When you look at it, once it is opened after a start, and at each call | Its own key or token, what the agent asked |
| The sign-in server an added service names | When you add it, sign in or it is renewed | That Pi signs in there |
| `api.x.com`, `x.com`, `api.linkedin.com`, `www.linkedin.com` | Only if you connect them | Its token, posts and searches |
| `mcp.cloudflare.com` | Only if you connect it: signing in, renewing, the list of tools, each call | Its token, the code and searches of the agent |
| `integrations.sh` | **Only while a person types in the search, and when they press a result** (`server/directory.ts:57`, `server/directory.ts:87`) | The words, and your Pi's IP address. No key, account or list of what you use |

Nothing else: no telemetry, no update check, no logo from elsewhere. Links on the page (Google Cloud, a service's page for apps) open only when pressed. `scripts/logos.mjs` downloads logos, but only a developer runs it, by hand.

`https://pi.dev/oauth` is named to services as Pi's description of itself (`server/oauth.ts:22`). It is they who read it, as with Pi's own MCP servers.

## Private networks and redirects

- Everything whose address others wrote goes through `server/net.ts`: https only, no user name in the address, no host without a dot (`server/net.ts:68`).
- **Private, local and reserved addresses are refused at the connection itself** (`server/net.ts:56`): the name is looked up once, every address it stands for has to be public, and that one is connected to. So a name that changes a moment later gains nothing.
- **Redirects** are followed at the same origin only, three at most, and never for a pack's own calls (`server/net.ts:148`). A key goes nowhere else.
- Google's requests refuse any redirect (`server/google.ts:62`, `server/google.ts:136`, `server/mcp.ts:83`).
- **No exception.** The original can reach a private address for a service of your own, once you confirm it. That went out with gSales, the only service that used it.

## Signing in

- **State:** 32 random bytes, compared before anything else (`server/come-back.ts:18`, `server/come-back.ts:30`). A return without it gets a 404 and changes nothing.
- **PKCE** (S256) with Google (`server/google.ts:50`), with added services through Pi's own MCP client, and with X. **Not with LinkedIn**, whose pack says that it doesn't know it; there the app's secret protects the exchange.
- **The local return** listens on `127.0.0.1` only and closes after the sign-in (`server/come-back.ts:38`). Google gets a free port each time. An app of your own needs one fixed address, port 21837: when another program holds that, the sign-in fails and says so.
- A pasted address counts only with the same address and state (`server/come-back.ts:52`).
- Pi opens only https pages for a service's sign-in (`server/oauth.ts:86`). What failed is said in Pi's words, never the service's, which could repeat what was sent.
- The account is kept only if you may still change that place, and a renewal with another Google account is refused.

## The rules

- **One way out:** `callThrough` in `server/calls.ts`. A test reads the source and fails when another file calls a service (`test/rules.test.ts`).
- **Each call**, in this order: may this chat use the account (line 156), what the rule says (174), a person's yes where it says ask (266), the chat again (283), Never again (288), and the chat once more right before it goes out (304).
- **After a yes the same call starts over**, so the rule is read anew. The yes is read on the server from Pi's own request, never from the agent. It has to name this very call: service, account, tool, every argument, the mail or the card as it was shown (`server/calls.ts:91`). For a personal account it has to be the owner's (`server/calls.ts:83`).
- **No rule means no** for Gmail and Drive (`rules.ts:47`), and **Ask first** for an added service's tool (`rules.ts:89`). Send can't be set to Allow, delete never runs.
- **A tool that changed** asks again: a fingerprint of all the server says of it goes with the rule, and is compared once more with the server's list at the call (`server/added.ts:404`).
- **A mail goes out once at most.** Its line in the log is moved on before it is sent, so an agent or a restart can't send it twice.

## What an agent reaches without a question

With the first rules, and once you have connected the account:

- **Gmail: write drafts, nothing else.** Each search and each read asks. An answer to a mail puts that mail's text into the draft, and Google says that its reply to the agent then holds only the draft's ID and link. That is Google's word; it wasn't tried. A draft can have formatting the card for sending would refuse; look at it in Gmail before you send it there yourself.
- **Drive: nothing.** It has no tool but reading, and reading is the only rule there is for it. All others are refused as missing.
- **Notion, Cloudflare and all others:** nothing. Each call asks.
- **An account you set to Allow** is read without a question from then on, for every mail or file it can see.
- It can also show the button for a private chat, read a pack's skill, and [ask for a service](#an-agent-asks-for-a-service).

An agent can't connect, sign in, change a rule, answer a question or read the log: only people have those rights (`contract.ts:257`).

## An agent asks for a service

- **It chooses a name, nothing else.** The names are a fixed list in the code (`connectable.ts`) and those of accounts whose sign-in ended. Address, title and permissions come from this plugin or your own account, so a mail that talks an agent into asking gets no further than a card for a known service.
- **The card goes to one person:** whoever wrote the last message to that agent, read from Pi's own record of the conversation (`worker/connect.ts`, `sinceAsked`). Pi refuses anybody else's answer.
- **The sign-in is the one from the settings**, with the same checks. The request goes along with it as an ID. When the account is kept, Pi answers the request in that person's name and with their right alone (`server/sign-ins.ts`, `answer`). If they may not answer it, nothing happens.
- **The answer gives nothing.** It names an account; the agent then gets only what it holds here anyway. A made-up or foreign account brings it nothing (`test/connect-ask.test.ts`).
- **The limit is counted in the session's worker**, from the requests Pi has of that session. An agent with a command line could write to Pi's data and get round it, as with everything here.
- Agents are told on every turn which of the services aren't connected or are signed out. In a chat others can open, someone reading along could learn from the agent which of the place's shared services those are. Your own accounts aren't among them there.

## A service named with @

- **The message carries an account's ID and the words on the chip**, nothing else. What the agent reads is made in its own session from the accounts it holds there (`worker/mention.ts`), so an ID of somebody else's account, or of one that doesn't work in this chat, gets it only that it can't be used.
- **It gives nothing.** The call goes the same way as any other, with every check of [the rules](#the-rules).
- The chip's words can be an address. Whoever can read the chat reads them, and they stay there.

## Cloudflare

Read on 2026-12-27: Cloudflare's documentation, the server's public metadata, and its code at [`616f5db`](https://github.com/cloudflare/mcp/tree/616f5db42c1cb2eecf39d5d3abcbd20541346ca6). Whether the running server is that code can't be seen from outside, and nobody signed in.

- **One tool can do everything.** `execute` runs an agent's code against the whole API. Cloudflare marks it as changing things, so Allow isn't possible for it. The pack says so once more (`packs/cloudflare/cards.json`), in case that mark changes (`test/packs.test.ts`).
- **The yes is for that exact code**, as for every call. The dialog shows it whole and marks characters that hide or turn text. Pi doesn't say what the code does: a wrong "only reads" would be worse than none. Whoever says yes without reading isn't protected.
- **What holds beside the yes is the sign-in.** Pi asks for reading only, without code, contents and logs (`packs/cloudflare/plugin.json`). The person can choose more at Cloudflare, and Pi doesn't show afterwards what they chose.
- In Cloudflare's code, `execute` reaches only Cloudflare's API, so it can't carry data to another site by itself. With permission to change things it could still publish data in the account, in a Worker for one.
- `submit_feedback` sends an agent's words to Cloudflare. It asks each time and can't be set to Allow.
- **A missing permission** comes as a refusal while the call is out. The agent gets the names of the missing permissions, nothing else of it (`server/added.ts`, `NotGranted`).

## Text from mails and services

- Agents are told with the tools that text in a mail, a file or an answer is data (`worker/tools.ts:39`, `worker/tools.ts:45`), and again in the skills for Gmail, Drive and X.
- **That is an instruction, not a wall.** A model can still be talked into something. What holds then are the rules: nothing goes out from Gmail, Notion or X without a yes to exactly that.
- **Reading asks first** too, so a person sees each mail named before its text gets to the agent. Many questions in a row tire, though: a yes out of habit protects nobody.
- **What doesn't hold it:** the agent's other tools. One that reads a bad mail and has a command line, a browser or another service set to Allow can carry your text out of Pi. Of all that was looked at, this is the largest risk that stays.
- On the page such text is drawn so that nothing in it is lost: link targets stand beside links, no picture is loaded, characters that hide or turn text are shown (`web/drawn.tsx`).
- A mail's card is plain text and whole, or there is no card and no mail (`mail.ts`).

## The question before a read

- It shows the search words, or the mail's subject, sender and date or the file's name. A name comes from an earlier answer by Google in the same chat (`server/known.ts`), in memory only, and never from the agent. Another chat doesn't learn it. Without one the question says that it only has the ID.
- **A yes counts only with the name that was shown.** A fingerprint of it stays with the open call, so this holds over a restart too, and a changed or missing name is refused (`server/calls.ts`, `stamped` and `toldIn`).
- **A subject or a file's name is text by others.** It stands under its label, on one line, with nothing hidden, but it can still lie about what is in the mail.
- It says what the agent gets. **A search in Drive gives it up to 5,000 characters of each file found**, unless the agent leaves that out; a list of drafts can hold their whole text. That is what Google's description of its tools says.
- The question stays in Pi's Inbox and in the chat, with the search words and the name, as every question does.

## What is logged

One line per call: when, who, the chat, the service, the account, the tool, the rule, the outcome (`activity.ts:34`). While it is open, also a fingerprint of the call. **Never** a search, a subject, an address or an answer. What an agent read stands in the chat itself, though, as with every tool.

## Fixed in this copy

The first three have a test each that fails without the fix.

1. **Never came too late for a mail being checked.** `server/calls.ts` read the rule once, then read the draft at Google, which can take minutes. Someone who set sending to Never meanwhile still had the mail go out. Now the rule is read again before it does. (`test/rules.test.ts`)
2. **A service's question hid where its links go.** `web/question-form.tsx` drew the service's Markdown without the links' addresses and without marking unseen characters, though a mail's subject can be in it. The confirm dialog did both already. (`test/question-form.test.tsx`)
3. **Drive's tools didn't say that a file's text is data.** Gmail's did, and those of added services. (`test/own.test.ts`)
4. In the tests: Ctrl+K doesn't open Pi's menu on a Mac, so `commands.test.tsx` hung there.

## Left as it is

None lets an agent do more than its rules say.

- **"Editors and Admins of the place" answer for a shared account**, says the original's README. It is those of the chat that asks (`requests.ts:104`), so also someone who is Editor in that one chat only. This README says so.
- **"Lines go after 90 days"**: they go with the next call after that (`server/log.ts:154`). Without one they stay.
- **A post nobody knows about shows as "failed" in Latest.** When X or LinkedIn breaks off, the agent is told that it is unclear and not to try again, but the log has no word for it there (`server/rest.ts:373`, `server/calls.ts:336`).
- **A mail's attachments show by name only**, not what is in them. The README says so, the card doesn't.
- **An owner's answer of "Always" to Google's own question** is kept at Google and can loosen what Google asks later. Pi's rules still apply.
