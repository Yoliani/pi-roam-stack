# Agent harnesses

Claude Code, Codex, OpenCode and Antigravity in Pi Roam, each with its own agent loop, tools, rules and sign-in: as the model of a session, or as subagents that Pi's agent starts, several at once.

- **As a session:** choose "Codex, its own agent" where you choose a model. The session is one of Pi's: in the sidebar, with its transcript, Stop, search and Inbox. The harness does the work.
- **As subagents:** ask Pi's agent, such as "let Claude Code review this and Codex run the tests". They work beside it, report by themselves, can be messaged, stopped and archived, and go on after a restart of Pi.

<img src="docs/subagents.png" width="820" alt="A chat in which Pi's agent started three harnesses as subagents: one has reported, two are at work">

| Harness     | Runs                                           | Sign in with          | Counts against              |
| ----------- | ---------------------------------------------- | --------------------- | --------------------------- |
| Claude Code | `npx -y @agentclientprotocol/claude-agent-acp` | `claude auth login`   | your Claude plan            |
| Codex       | `npx -y @agentclientprotocol/codex-acp`        | `codex login`         | your ChatGPT plan or key    |
| OpenCode    | `opencode acp`                                 | `opencode auth login` | the providers you set there |
| Antigravity | `agy acp`                                      | `agy login`           | your Google plan            |

They speak the [Agent Client Protocol](https://agentclientprotocol.com). Claude Code and Codex do so through the official adapters, pinned to a version (`harnesses.ts`); `npx` fetches each once. Pi Roam never reads, copies or stores a harness's credentials.

## Requirements

- macOS or Linux, on the machine the session works on.
- The harness installed there, signed in, and on the `PATH`. For Claude Code and Codex also Node's `npx`.
- A model of another provider in Global. Until this Pi has had one, the harnesses aren't offered, so that none becomes the model of new sessions by itself.

To run another command, set `PI_HARNESS_CLAUDE_CODE_COMMAND`, `PI_HARNESS_CODEX_COMMAND`, `PI_HARNESS_OPENCODE_COMMAND` or `PI_HARNESS_ANTIGRAVITY_COMMAND` where Pi runs (a command line, split at spaces).

## It asks first

A harness asks before it changes files or runs commands. The question stands under its step in the chat and in the Inbox, and work waits until somebody answers.

<img src="docs/question.png" width="820" alt="A harness's question in the Inbox: the command it wants to run, with Allow and Deny">

- **Only people answer.** No agent can, and none sees or changes how a harness starts.
- **Each answer counts once.** "Always allow" isn't offered: it would change the harness's own rules for good.
- What can't be shown whole can only be refused.
- Rules in the harness's own settings still count: a command you always allowed there runs without a question.
- **Antigravity asks before commands, but changed files in its folder at once** when it was tried (1.6.4). So no agent can start it. You can, and its name in the picker says it.
- OpenCode has no mode that asks. It gets rules for that one start, over its configuration, whose files stay as they are.

**To change it:** the settings of the place Global, Agent harnesses. An Admin can let a harness start by its own settings, as in a terminal, also when an agent starts it. OpenCode then asks nothing, and its name in the picker says so. **At work at once** says how many work at the same time in one session: 3 at first, the others wait and say so.

<img src="docs/settings.png" width="820" alt="The settings: how each harness starts, and how many work at once">

A place can switch the harnesses off for itself and what is below it, as any model provider.

## What it can do, and where

- It works in the folder and on the machine of its session, only while the session's agents may work there.
- It keeps its own tools, rules, hooks, MCP servers and memory. Pi's tools, skills and AGENTS.md aren't passed on; most harnesses read the folder's own.
- A subagent gets its task alone, never the chat. When you switch a session to a harness, it is told what was said before, without what tools gave.
- What it writes goes to its own company, as in a terminal.

## Limits

- Text only, for now: no pictures, and not the harness's own slash commands, models, effort, context or cost.
- A message you send while it works is told at its next step: its turn ends there and goes on in the next one.
- A turn cut by a restart goes on in the harness's own session, which looks first at what is done. A question from before is asked again.
- A subagent can't be held to a list of tools, so a harness is refused with one.
- `/compact` does nothing: a harness makes room in its context itself.
- After you edit or branch a chat, the harness starts afresh and is told the text.
- It gives no single answers beside a chat, so Council and Live Voice don't offer it.
- A harness that says it works on in the background is not followed after its turn.

## Harness conversations

The older way: a conversation with a harness as a thing of its own beside a chat. Make a "Harness conversation", or press the button before the model in a session's composer. Model, effort and mode appear below its field once the harness first started.

- Nothing reports to the agent that started one (`make`, `prompt`, `read`, `stop` in `api("edgardo__harnesses__conversation")`), its questions show only in its view, and a restart cuts its turn. Better start a session or a subagent.
- It starts by the harness's own settings when you make it, and asks first when an agent does. An agent can't make one with OpenCode or Antigravity.
- Sending, stopping, approving and configuring need Use of its machine (Work, for agents). Only people approve and change settings.
- The last 1,000 lines are kept here. Deleting one leaves the harness's own history in place. A process ends after five idle minutes.

## The other two plugins

[Claude Code](../pi-roam-claude-code/README.md) and [Antigravity](../pi-roam-antigravity/README.md) put those companies' models in Pi's picker with **Pi's** tools and plugins. This plugin runs the harness itself.

## Add a harness

Any agent that speaks ACP over stdio: add its entry to `HARNESSES` in `harnesses.ts`, with the mode in which it asks.

## Develop

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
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
engine/page.tsx        the settings, a step's card and the question's form
contract.ts, acp/run.ts, runs.ts, store.ts, server.ts, worker.ts, conversation-*.tsx, harness-*.tsx
                       the harness conversations
test/fake-harness.mjs, test/fake-acp.mjs   the stand-ins the tests run
```

The conversation's ACP client began as the Antigravity conversation of `edgardo.antigravity`.
