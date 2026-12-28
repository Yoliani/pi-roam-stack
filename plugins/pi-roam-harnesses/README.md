# Agent harnesses

Claude Code, Codex, OpenCode, Antigravity and Devin in Pi Roam, each with its own agent loop, tools, rules and sign-in: as the model of a session, or as subagents that Pi's agent starts, several at once.

- **As a session:** press **New** and pick who works on it, right under the message box: Pi, Claude Code, Codex, OpenCode, Antigravity or Devin. The session is one of Pi's: in the sidebar, with its transcript, Stop, search and Inbox. The harness does the work.
- **In a chat you have:** the logo before the model goes on with another harness, or back with Pi. It says first what that does.
- **As subagents:** ask Pi's agent, such as "let Claude Code review this and Codex run the tests". They work beside it, report by themselves, can be messaged, stopped and archived, and go on after a restart of Pi.

- **Each with its own model, effort and speed,** before its first use: on New, in a chat and for subagents.

<img src="docs/new.png" width="820" alt="The start screen of a new session: under the message box a harness's model, its effort and its speed, whose list says that fast is twice the speed with increased usage, and a row with Pi, Claude Code, Codex, OpenCode, Antigravity and Devin, Codex picked">

<img src="docs/subagents.png" width="820" alt="A chat in which Pi's agent started three harnesses as subagents: one has reported, two are at work">

| Harness     | Runs                                           | Sign in with          | Counts against              |
| ----------- | ---------------------------------------------- | --------------------- | --------------------------- |
| Claude Code | `npx -y @agentclientprotocol/claude-agent-acp` | `claude auth login`   | your Claude plan            |
| Codex       | `npx -y @agentclientprotocol/codex-acp`        | `codex login`         | your ChatGPT plan or key    |
| OpenCode    | `opencode acp`                                 | `opencode auth login` | the providers you set there |
| Antigravity | `agy acp`                                      | `agy login`           | your Google plan            |
| Devin       | `devin acp --process-model in-process`         | `devin auth login`    | your Devin plan             |

They speak the [Agent Client Protocol](https://agentclientprotocol.com). Claude Code and Codex do so through the official adapters, pinned to a version (`harnesses.ts`); `npx` fetches each once. Pi Roam never reads, copies or stores a harness's credentials.

## Requirements

- macOS or Linux, on the machine the session works on.
- The harness installed there, signed in, and on the `PATH`. For Claude Code and Codex also Node's `npx`.
- A model of another provider in Global. Until this Pi has had one, the harnesses aren't offered, so that none becomes the model of new sessions by itself.

To run another command, set `PI_HARNESS_CLAUDE_CODE_COMMAND`, `PI_HARNESS_CODEX_COMMAND`, `PI_HARNESS_OPENCODE_COMMAND`, `PI_HARNESS_ANTIGRAVITY_COMMAND` or `PI_HARNESS_DEVIN_COMMAND` where Pi runs (a command line, split at spaces).

## Choose who works

- **On New** a harness that isn't installed or signed in is dimmed. Pick it to read what to do; **Look again** asks the machine anew. Pi asks each machine with the harnesses' own commands (`claude auth status`, `codex login status`, `agy models`, `devin auth status`) and reads only whether they succeed. OpenCode works without a sign-in too, so only whether it is installed is told.
- Pi doesn't tell a plugin which machine you picked on New. So the row goes by the machine the project usually works on, and names every other one where the harness isn't ready.
- The message box still says "Message Pi…" with a harness picked, on New and in a chat: a plugin can't change those words without getting in the way of others that do.
- **In a chat**, a switch counts from your next message, and not while an answer is being written.
  - **To a harness:** it is told the messages and answers so far, not what tools gave. That text goes to its company. Pi's skills, subagents, checklist and other plugins aren't there.
  - **To Pi:** it reads the whole chat, also what the harness said and did.
  - **Back to a harness:** it still knows its part and is told what was said meanwhile, also by another harness.
- A subagent keeps the one it was started with.
- **Change model…** in the command menu offers Pi's models, or while a harness works, its own.
- **Beside another plugin with a model picker of its own**, that picker shows where Pi is chosen, on New and in a chat, and the row works. Pi then reports in the browser's console that two plugins replace the picker; nothing is broken. Pi goes by the folders' names: where the other plugin's comes before this one's, the row isn't there and the harnesses stand among the models.

## Model, effort and speed

Pick the harness, then its model, then its effort, then how fast it answers, each only where that harness and model offer it. "Its default model" leaves all three to the harness, and the line below the message box says which that is.

| Harness | Where its list comes from | Effort | Speed |
| --- | --- | --- | --- |
| Claude Code | what `claude` answers when a program opens it (`initialize`), without settings, hooks, MCP servers or a stored session | per model | fast, where the model has it; it needs extra usage turned on in your Claude account |
| Codex | `codex debug models` | per model, and the one it starts with | fast, with what Codex says of its use |
| OpenCode | `opencode api model.list` where its service runs already, else `opencode models --standalone` | per model with the service; else once the model worked here | not offered: some models are listed a second time as fast ones |
| Antigravity | `agy models` | part of its ids | not offered |
| Devin | `devin models list` | part of its ids | fast, priority or ultrafast, with the price beside the normal one |

- **No prompt is sent and no session is opened for a list.** What else a command prints, such as Claude Code's account, isn't kept.
- **When:** once when Pi starts, for the machine it runs on, and when somebody looks at a harness on New or in a chat, on the machines used there. A list serves half a day. **Look again** on New and **Refresh models** in the settings read them at once. New says how old a list is.
- **A list that fails** keeps the last good one, New says so, and the harness starts all the same.
- **What a harness tells while it works counts more than its list.** A model stays listed for a month after it was last told of, as your machines may have different ones.
- **What runs is read back.** If the harness works with another model, effort or speed than you chose, the line below the message box says so, with its reason where it gives one, and so does the start of the answer, for an agent that started it.
- **Fast is off at first,** and again when you choose another model. It often uses more of your plan: what the harness says of that stands under it.
- **Where effort and speed are part of a model's id** (Antigravity, Devin), its variants are one model here, and the exact id that is listed is what runs. A combination that isn't listed isn't offered.
- **Agents** find the same in Pi's list of models: `codex/<model>` with `thinking` for its effort, and `codex/<model>+fast` for its speed. In forms, such as session defaults, a speed is a row of its own, as Pi's choice of a model has no place for one.
- **Not offered:** efforts Pi has no name for, such as Codex's `ultra` and `persistent`, and Claude Code's ultracode. The effort you set in Codex's own configuration isn't in its list, so a model starts with its maker's.
- With `PI_HARNESS_…_COMMAND` set, no list is read, unless `PI_HARNESS_…_LIST_COMMAND` (such as `PI_HARNESS_CODEX_LIST_COMMAND`) names a shell command that prints one as the harness does. The models are then learned as it works.

<img src="docs/speed.png" width="820" alt="A chat on Codex with a model, its effort and fast chosen; the line below the message box says that it works at normal speed, and why">

## In a chat with a harness

<img src="docs/session.png" width="820" alt="A chat on Claude Code: its commands under the slash, its model, context and cost under the message box, and a line with its mode, its limits and its plan">

Everything here is what the harness tells. What it doesn't tell isn't shown.

| | Claude Code | Codex | OpenCode | Antigravity | Devin |
| --- | --- | --- | --- | --- | --- |
| A message while it works | goes into its turn | goes into its turn | goes into its turn | ends its turn after the step, then it goes on with your message | as Antigravity |
| Limits of your plan | yes | yes | not told | not told | not told |
| Cost | yes | not told | yes | not told | not told |

- **Context and cost** are Pi's own figures under the message box. The cost is at list price, also where your plan covers it.
- **`/`** lists the harness's own commands once it started in the chat. `/compact` is Pi's and does nothing here: a harness makes room by itself.
- **Pictures and files:** a picture goes to the harness as a picture, a file as its text and path. If its model takes no pictures, it says so.
- **The line below the message box** has its mode, the two fullest limits, and its plan with what is done. Only an Admin changes how a harness starts, in the settings.

## Devin

The [Devin CLI](https://docs.devin.ai/cli), over its own ACP server (`devin acp`). Install it with `brew install --cask devin-cli` or its installer, then run `devin auth login`. Pi looks on your `PATH`, in Homebrew's folders and in `~/.local/bin`; a `devin` inside a desktop app isn't taken.

- **It changes files in its folder without asking.** Over ACP it has no mode that asks for that (3000.18.13): its modes are Code, Smart, Ask, Plan and Bypass, and it is started in Code. By Devin's documentation it asks there before commands and web requests. So, as with Antigravity, no agent can start it until an Admin allows it, and its name says it.
- **Smart and Bypass can't be turned on from a chat**, nor by an answer to one of its questions. `/plan`, `/ask` and `/code` work, and a mode that does less stays until you leave it.
- **Not given to it from here:** `/login`, `/logout`, and what sends work to its cloud (`/share`, `/handoff`, `/cloud-setup`, `/upload-secrets`). Its sign-in stays its own: only whether `devin auth status` says you are signed in is read. Devin Cloud isn't used.
- **Its questions with fields** come as a form in the chat and in the Inbox. Only people answer.
- **Each of its models says whether it takes pictures.** Effort and speed are part of a model's id; [they are chosen apart here](#model-effort-and-speed). `/fast` is its own command.
- **It loads your Devin settings, and those of other tools it imports**, such as Claude Code's skills and hooks, and starts your MCP servers each time. Such a server may start a program that stays when Devin ends, as in a terminal.
- It is started so that its agent runs in that one program: by itself it may start a background daemon that would stay.

Tried with the real one (3000.18.13) on 2026-12-28: its sign-in status, its start with a new session, and one short message with its answer, its context's use and its models. Tried with a stand-in only: its steps and questions, forms, stopping it, a message while it works, pictures, another model, its commands, and going on after a restart.

## It asks first

A harness asks before it changes files or runs commands. By its own rules a command that only looks may run without a question: Claude Code and Codex listed a folder so when they were tried. The question stands under its step in the chat and in the Inbox, and work waits until somebody answers.

<img src="docs/question.png" width="820" alt="A harness's question in the Inbox: the command it wants to run, with Allow and Deny">

- **Only people answer.** No agent can, and none sees or changes how a harness starts.
- **Each answer counts once.** "Always allow" isn't offered: it would change the harness's own rules for good.
- What can't be shown whole can only be refused.
- Rules in the harness's own settings still count: a command you always allowed there runs without a question.
- **Antigravity and Devin ask before commands, but change files in their folder at once.** Antigravity did when it was tried (1.6.4); [Devin](#devin) has no other mode for it. So no agent can start them. You can, and their names in the picker say it.
- OpenCode has no mode that asks. It gets rules for that one start, over its configuration, whose files stay as they are.

**To change it:** the settings of the place Global, Agent harnesses. An Admin can let a harness start by its own settings, as in a terminal, also when an agent starts it. OpenCode then asks nothing, and its name in the picker says so. **At work at once** says how many work at the same time in one session: 3 at first, the others wait and say so.

<img src="docs/settings.png" width="820" alt="The settings: how each harness starts, and how many work at once">

A place can switch the harnesses off for itself and what is below it, as any model provider.

## What it can do, and where

- It works in the folder and on the machine of its session, only while the session's agents may work there.
- It keeps its own tools, rules, hooks, MCP servers and memory. Pi's tools, skills and AGENTS.md aren't passed on; most harnesses read the folder's own.
- **It runs with your own settings, hooks and memory, as in a terminal.** Where Claude Code is set to turn on Remote Control at startup, it connects at each start from Pi too, so the chat may show in your Claude account. Hooks, such as a memory tool's, may save a row, and your prompt too, before the harness reads it; asking it not to save can't prevent that. A harness's own plugins load too when Pi starts it, and may renew their sign-ins or contact their services.
- A subagent gets its task alone, never the chat. When you switch a session to a harness, it is told what was said before, without what tools gave.
- What it writes goes to its own company, as in a terminal.

## Limits

- **A message you send while it works** reaches it after the step that runs. A harness that says it can takes it into its turn (Claude Code, Codex, OpenCode 2.5). Antigravity 1.6 and Devin don't: such a one ends its turn there and goes on in a new one, and the chat says so while it works.
  - It is given once and never cuts the turn. If the harness doesn't take it, it gets it when the turn is over, or with your next message if you stop the turn.
  - If the harness never says whether it took it, the chat tells you, and it isn't sent again by itself: look whether the answer covers it. Do the same if Pi restarts or the harness ends at that very moment.
  - A picture for a harness that takes none leaves out that one message; the chat says so, and the work goes on.
- **A captain** (Captains plugin) can have harnesses in its crew, but its own chat should stay on Pi: a harness has none of the tools that start and lead a crew.
- Where a model is on one of your machines only, a chat on another says so when it starts.
- Tried with the real ones on 2026-12-28 for 0.8.0: their lists. Choosing a model, an effort and a speed, and reading them back, were tried with a stand-in only, written after the adapters' code and those lists. How Antigravity names its models at work wasn't seen: both ways it is known to have are handled.
- Tried with the real ones: one short question each to Claude Code, Codex and OpenCode on 2026-12-27. A message in the middle of a turn, pictures and choosing another model were tried with a stand-in only, and Antigravity not at all in this version. For Devin see [its part](#devin).
- Questions with fields to fill in are asked by Devin alone; the others aren't told that they may.
- A turn cut by a restart goes on in the harness's own session, which looks first at what is done. A question from before is asked again.
- A subagent can't be held to a list of tools, so a harness is refused with one.
- `/compact` does nothing: a harness makes room in its context itself.
- After you edit or branch a chat, the harness starts afresh and is told the text.
- It gives no single answers beside a chat, so Council and Live Voice don't offer it.
- A harness that says it works on in the background is not followed after its turn.

## Harness conversations

The older way: a conversation with a harness as a thing of its own beside a chat. Make a "Harness conversation" with **+** in a session. Model, effort and mode appear below its field once the harness first started.

- Nothing reports to the agent that started one (`make`, `prompt`, `read`, `stop` in `api("edgardo__harnesses__conversation")`), its questions show only in its view, and a restart cuts its turn. Better start a session or a subagent.
- Devin isn't offered here.
- It starts by the harness's own settings when you make it, and asks first when an agent does. An agent can't make one with OpenCode or Antigravity.
- Sending, stopping, approving and configuring need Use of its machine (Work, for agents). Only people approve and change settings.
- The last 1,000 lines are kept here. Deleting one leaves the harness's own history in place. A process ends after five idle minutes.

## The other two plugins

[Claude Code](../pi-roam-claude-code/README.md) and [Antigravity](../pi-roam-antigravity/README.md) put those companies' models in Pi's picker with **Pi's** tools and plugins. This plugin runs the harness itself.

## Add a harness

Any agent that speaks ACP over stdio: add its entry to `HARNESSES` in `harnesses.ts`, with the mode in which it asks and the command that lists its models, and how that list is read to `engine/lists.ts`.

## Develop

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
CHROMIUM_BIN=<chromium> npm run shots:models -- [folder]
```

```text
harnesses.ts           the harnesses: their commands, sign-ins, plans and how they ask
acp/acp.ts             one harness process: JSON-RPC over stdio, and why it failed in plain words
acp/launch.ts          starts a harness's program, here or on another machine
acp/told.ts            what an update says of a tool call, wherever a harness puts it
engine/contract.ts     the model provider, its settings, and the question people answer
engine/server.ts       the provider's one thing, its models and settings
engine/provider.ts     answers Pi's requests: one turn of a harness, in pieces
engine/turn.ts         one conversation's harness: its session, its turn and its steps; knows nothing of Pi
engine/step.ts         the tool that shows a step, waits for it and asks people
engine/prompt.ts       what a harness is told of the conversation
engine/slots.ts        how many work at once
engine/here.ts, engine/here-server.ts
                       which harnesses can work on a place's machines
engine/now.ts, engine/now-doc.ts, engine/reading.ts
                       what a harness tells of itself: read, kept, given to the page
engine/models.ts       a model with its efforts and speeds, and the exact id of a choice
engine/lists.ts, engine/lists-server.ts, engine/listed.ts, engine/machines.ts
                       the harnesses' own lists: read, asked on each machine, told to the page
engine/rows.ts, engine/known-v1.ts
                       what is known of the models, in Pi's lists, and as it was kept before 0.8.0
engine/speed.tsx       the choice of a speed
engine/now-line.tsx    the line under a chat's message box, and its commands
engine/fields-form.tsx a harness's questions with fields
engine/find.ts         finding a program outside desktop apps
engine/start-row.tsx   the row on New, and Pi's model picker without the harnesses
harness-button.tsx     the button in a session's composer, and what a switch does
engine/page.tsx        the settings, a step's card and the question's form
contract.ts, acp/run.ts, runs.ts, store.ts, server.ts, worker.ts, conversation-*.tsx, harness-*.tsx
                       the harness conversations
test/fake-harness.mjs, test/fake-acp.mjs, test/fake-list.mjs   the stand-ins the tests run
```

The choice of model, effort and speed follows the idea of [T3 Code](https://github.com/pingdotgg/t3code) (MIT); none of its code is here.

The conversation's ACP client began as the Antigravity conversation of `edgardo.antigravity`.
