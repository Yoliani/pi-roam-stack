# Council

Put a question to several models at once. They answer alone, read each other without names, and one of them sums up what they agree on, what stays disputed and what would settle it.

<img src="docs/outcome.png" width="820" alt="An outcome: the answer, what they agree on, what is still disputed, and below it each member with who changed its mind">

- **In the sidebar**, Councils has a line for each, with the working sign while it discusses. Press the heading to fold the list away: it then says how many there are and whether one is at work or has a new answer.
- **A new answer** stands on a council's line once it has an outcome you haven't seen, until you open that discussion. It is yours alone, and only for a council you have asked or read before. A question your agent put counts only if you have.
- **Set one up** with **+** at Councils in the coding app's sidebar. It starts with three of your models, so **Make** is enough. Change the models, their thinking levels and who sums up, and give a member a part of its own, such as "look for what can go wrong". A council has 2 to 6 members, and a model may sit twice.
- **Ask** on its page, with text to go along if you like. Before you start, it says how many model calls that makes and roughly what they cost.
- **Watch it live.** The outcome stands on top once it is there. Below it is each member's answer in a sentence, round by round; **Read their reasons** opens all of them. Who changed its mind says so, and why.
- **Ask a follow-up** in the same discussion: the members know what was said before. Past discussions stay until you remove them.

<img src="docs/new.png" width="820" alt="A new council with three members, each with a model and a part of its own">

<img src="docs/phone.png" width="300" alt="The same outcome on a phone, its parts one after another">

## How a discussion goes

1. **Round 1:** every member answers at the same time. None knows what another says.
2. **Rounds 2 and 3, if you want them:** each reads the last answers of the others, as "member A" and "member B", never with a model's name. It says where it disagrees and why, and may change its mind. Two rounds are usual.
3. **The summary:** the one who sums up is told to report disagreement as it is, to call nothing agreed that a member rejected, and to add no view of its own. It is still a model's summary: the members' own answers are below it to check.

With 3 members and 2 rounds that is 7 calls: 3 + 3 + 1.

<img src="docs/under-way.png" width="820" alt="A discussion in its second round: one member has answered, two are still at it, with a Stop button">

## Which models can sit in it

Every chat model that Pi offers for new sessions in the council's place, with two exceptions:

| Provider | |
| --- | --- |
| Those built into Pi, with a key or a sign-in | Yes |
| Your own endpoints, and providers with an address of their own | Yes |
| [Claude Code](../pi-roam-claude-code/README.md), on your Claude plan | Yes. It is started without tools, for one answer |
| [Antigravity](../pi-roam-antigravity/README.md) | No. It runs a loop of its own, in which its web search and the commands you allowed in its settings work. Members get text only |
| [Agent harnesses](../pi-roam-harnesses/README.md) | No. They are whole agents with tools of their own, and work in a session only |
| Another plugin's | Yes, if it makes plain requests. Council can't tell what a provider does by itself |

Which models may be used is asked again at every question. If one is gone, nothing is called and the page says which.

## What it costs

- The estimate takes four characters for a token and a usual length for answers and thinking. Real costs can be several times higher or lower.
- A price of 0 counts as "on a plan or price unknown", never as free.
- Afterwards the page says what the calls cost at list prices, as far as the providers say. A call that was cut off may be charged too, and nobody says how much.
- Each answer has at most 12,000 tokens, or 32,000 from the level "high" on, its thinking included. Claude Code may not keep to that. At most 12,000 characters of an answer are kept.
- At most 3 discussions run at once in the whole Pi.

## When something goes wrong

- **A member fails or takes too long** (5 minutes, unless you change it): the others go on, and its card says why. **Ask it again** makes its calls and a new summary; the others don't see its answer.
- **Fewer than two answers:** there is no summary. **Go on** asks those who failed again.
- **Stop** ends the calls that are out and makes no more. **Go on** makes the ones still missing.
- **Pi stops in the middle:** the discussion is marked as interrupted. Nothing is called again until you press **Go on**.

## Who sees it

Whoever sees a council in a list sees also whether it discusses and when it last answered, nothing more. Which answers you have read is kept for you alone.

A council lives in a place, as a document does: whoever that place is shared with sees it and its discussions. In a place of your own that is you, and the Pi's owner. Viewers read, participants ask, editors change it.

Members get your question, the text you add and each other's answers. They have no tools, no files and nothing of your chats. What one writes reaches the others as marked text, with the instruction not to follow what it says. That lowers the risk that one steers another; it doesn't rule it out. Pictures in an answer are shown as links, so the page loads nothing an answer names.

## Agents

An agent can put a question to your council and read the outcome, with a link to the discussion. Its tools say that this makes many paid calls and is only for when you ask. That is an instruction, not a lock. An agent can't make or change a council.

If you stop the agent while it waits, the discussion goes on. Stop that on its own page.

## Good to know

- Pi keeps the code that calls a model on a session's side. So each question gets a private session named "Council: …", which is removed at the end. The Pi's owner sees it in the sidebar meanwhile. Nothing runs in it but the calls.
- In Pi's own sidebar a council in a place you have open stands twice: under Councils, and in its place.
- A follow-up asks the members the council has now. If you changed them, a letter may stand for another model than before.
- Models are asked to begin with a line that says their position. One that doesn't is shown whole.

## Development

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
```

The tests run real Pis with scripted models (`test/models/`). No real model is asked, and nothing is spent.

| File | What is in it |
| --- | --- |
| `contract.ts` | The council: its members, its discussions, and who may do what |
| `prompts.ts` | What the models are told, and what is read out of their answers |
| `engine.ts` | Carries a question through its rounds |
| `turn.ts` | Which calls a question still lacks, and what it cost |
| `room.ts`, `worker.ts` | The session the calls are made in, and the calls |
| `store.ts`, `server.ts` | What is kept, and each act with its checks |
| `tools.ts` | The agents' tools |
| `facts.ts` | Says on a council's row in Pi's lists whether it discusses, and when it last answered |
| `news.ts`, `read-mark.ts` | Whether that answer is new to you, and marking it read |
| `estimate.ts` | Calls and costs before the start |
| `setup-form.tsx`, `screen.tsx`, `question.tsx`, `turn-view.tsx`, `rail.tsx` | The form, the page and the sidebar's part |

## License

[MIT](LICENSE).
