# API

Work with your Pi's sessions from scripts and other tools: list projects and sessions, start a session, send it a message, wait for the answer, read what was said, stop it. It is off until you turn it on, and every request needs a key you make.

It needs Pi Roam 1.12.0 or newer.

## Start

1. In Pi's settings, under **This Pi**, open **API**. Only owners see it.
2. Turn on **Answer API requests**.
3. Make a key with **New key…** and copy it: it is shown once.
4. Try it:

```sh
export PI_ROAM_API_KEY=piapi_…
node cli/pi-roam-api.mjs projects
node cli/pi-roam-api.mjs start Webshop "Run the tests and tell me if we can ship." --wait --text
```

`cli/pi-roam-api.mjs` is one file without dependencies, for Node 20 or newer: copy it where you need it. `help` lists its commands. It looks for the Pi at `http://127.0.0.1:8799`; set `PI_ROAM_URL` for another address. [docs/http.md](docs/http.md) describes the HTTP API, with examples for `curl`.

## Keys

| A key can | Unless you choose more |
| --- | --- |
| Read: list projects, sessions, machines and models, and read transcripts | Always |
| Send messages and stop sessions | No |
| Start sessions, each with its first message | No |

You can limit a key to some projects, with everything below them, and give it an end date (90 days unless you change it). The page shows when each key was last used, to the minute. Revoking one ends it at once; sessions it started go on.

**A key that sends or starts is as good as access to your machines.** Whoever has it can tell an agent to run commands and change files there, as you. Treat it like a password: don't put it in a repository or a chat, and don't give it to an agent you wouldn't give your shell.

A key that only reads is not harmless either: transcripts hold whatever was said, secrets too.

## What keeps it safe

- **It acts for the owner who made the key, and never beyond them.** Every request is run as that person, so Pi decides anew each time what they may see and do. If they stop being an owner, their keys stop too.
- **Outside a key's projects there is nothing.** No answer names a place beyond them, not even the project around them, and another project's session is answered like one that doesn't exist. If a session moves out, it is gone for the key, also when an earlier request is repeated. What was said in a session is given as it is, though, and may mention other places. A key limited to projects can't choose a machine or folder either, only where its projects start sessions anyway. But an agent it talks to can still reach what that session's machine allows.
- **Only a hash of each key is kept**, compared in constant time. Keys and messages are in no log, error or table of this plugin. A message is in its session, as any other.
- **A repeat acts once.** Whatever starts or sends something carries an id. Sent again with the same id, it gives the first answer, for 30 days, while the key still reaches the session. If the server stopped in the middle of a start, a repeat is refused rather than started twice.
- **Other websites are refused**, and your own sign-in counts for nothing here: without a key, a signed-in browser gets no answer.
- **There are limits:** 300 requests a minute for a key, 20 of them that start, send or stop; 8 that wait at once, and 40 of all keys together; bodies up to 256 KiB.
- **You and the agent see it.** A message sent with a key says so in the transcript, and the agent reads that it came through a script, with the key's name.
- **Sessions' agents can't make keys** or turn the API on: only an owner can, on the page.

## Reached from outside

Without **Also answer from outside**, the API answers only requests made on this device, even if your Pi has a public address or is open through Radius. Everybody else gets the same 404 as while the API is off.

With it, a key works from any device that reaches your Pi. Then anyone who gets a key that sends or starts can run commands on your machines from anywhere. Use https, short end dates and one key per script, and limit each to its project. The command-line client sends a key over plain http only to the device it runs on.

A reverse proxy on the same device must pass on the host name it was asked for. One that says `localhost` instead, and adds no `X-Forwarded` header, looks like this device to Pi.

## Limits

- No deleting, archiving, renaming, roles, sign-ins, provider keys, plugins or direct commands, on purpose.
- Only a session's main conversation, not its subagents', and only text: no pictures, files or mentions.
- Questions an agent puts to a person in Pi aren't shown: they are answered there.
- An answer comes whole, not word by word.
- A message that waits behind a run stays queued when you stop the run, as Pi keeps it. It goes to the agent with the session's next run.
- Machines are those a project's sessions can use. Only a key for all projects can choose one.
- Up to 50 keys, revoked ones among them until you remove them.
- The counts per minute are in memory: a restart starts them over. When over 1,000 addresses try wrong keys in one minute, the later ones share a count.
- A session's place is checked right before each act and each answer. One that moves in that very instant may still get the message.

There is no MCP server yet.

## Files

| File | What it is for |
| --- | --- |
| `routes.ts`, `bodies.ts`, `refusal.ts` | The routes, what they take in, and how they refuse |
| `guard.ts`, `token.ts`, `meter.ts` | Who a request is by, a key's text, the counts |
| `places.ts`, `work.ts`, `outcome.ts` | What is read and done as the key's maker; what became of a message |
| `store.ts`, `settings.ts`, `own.ts` | What is kept, the owners' object over it, what the page shares |
| `api-page.tsx`, `key-form.tsx`, `sent-row.tsx` | The page, its form, a sent message in the transcript |
| `cli/pi-roam-api.mjs` | The command-line client |

## Credit

The idea comes from [roam-api](https://github.com/thelaggingway/pi-roam-plugins) by thelaggingway, which covers much more. This plugin was designed and written anew, without its code or texts.
