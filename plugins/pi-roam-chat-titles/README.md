# Chat titles

Pi names a chat after its first message, cut at 100 characters. With this plugin a model writes a short title in its place, about 2 to 6 words in the message's language.

The chat doesn't wait for it: it shows Pi's name until the title is there.

<img src="docs/menu.png" width="700" alt="The sidebar, where a session's menu offers Write a new title beside chats that have short titles">

## What it renames

- **By itself, only a new chat**, after its first message, and only while it still has the name Pi made from that message. A name given by you, by an agent or by another plugin stays, also one given while the model is writing. A captain's crew sessions have such names, so nothing is asked about them.
- **When you ask:** **Write a new title** in a session's menu in the sidebar, or in the command menu. It names the chat from its recent messages and replaces any name. It needs the right to rename the chat.
- Nothing renames older chats by itself.

## Settings

**Chat titles** is in a place's Settings. Pi has one at Global, switched on. A project or a session can have its own (Override here) or none (Disable here).

<img src="docs/settings.png" width="700" alt="The settings: a sentence that the first message goes to a model, a switch for writing titles and one for the default model">

- **Write a title for new chats** switches it off. Then nothing is asked and nothing is done.
- **Use the default model** takes `gpt-6-luna` at low effort from your OpenAI Codex provider. Without that provider it takes the chat's own model. It never takes another provider by itself.
- Off, you pick the model and how hard it thinks. If your model isn't there any more, chats keep Pi's name.

A session's own agents can't change these settings.

## What goes to the model

- **For a new chat:** the words of the first message, at most 2,000 characters. No attached files, no tool results, no other chats.
- **For a new title:** the recent messages and answers, each clipped, at most about 4,000 characters. No tool calls or results.
- Text that looks like a key, a token or a password is replaced by `[secret]`. This catches common shapes, not every secret.
- The messages are sent as data to name. An order in them doesn't change the task, though no model can be made certain of that. The answer is cut to one line of at most 60 characters.

The request counts against that model's quota and shows in the session's spend.

## Limits

- A failed, cut or useless answer is tried once more, then the chat keeps Pi's name.
- A rename that lands in the few milliseconds between the check of the name and the write is replaced. Pi has no rename that checks the old name; its own naming has the same gap.
- A chat given a name that is exactly its first message, by whoever made it, looks like one Pi named and gets a title.
- A title cut short by a restart is written when the session is next used.
- **Chats with another agent** (Agent harnesses) get titles too, when the harness is the session's model: Pi names those chats the same way. A harness is never asked for a title, so without OpenAI Codex or a model you picked, they keep Pi's name. Not tried with a real harness.
- Providers with connection settings of their own, such as a compatible endpoint, can write a title only for a chat that already runs on them, and **Write a new title** there only after that chat has run since the session's worker started.
- No real model has been asked yet: the tests use a scripted one.

## Development

Needs Pi Roam 1.12.0 or newer, and Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
```

The tests run real Pis with a scripted model provider (`test/models/`). Nothing is spent.

```text
contract.ts   the settings, and what the server and the worker offer each other
text.ts       the prompt, what is sent, and what is kept of an answer
choose.ts     which model is asked
ask.ts        the request, beside the chat
writer.ts     the first title and a new one, and what is stored for a restart
worker.ts     hooks a session's first run
server.ts     the settings, the checked rename, and "Write a new title"
settings.tsx  Chat titles in Settings
web.tsx       the page: settings and the two menus
```

Stored: the settings (version 1) and, per session, how far its first title got (`edgardo.titles.state`, version 1). Nothing older to migrate.

## License

[MIT](LICENSE). The idea comes from thread titles in [T3 Code](https://github.com/pingdotgg/t3code). The code and the prompt here are written from scratch.
