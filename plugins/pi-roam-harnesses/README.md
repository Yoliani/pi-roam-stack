# Agent harnesses

Hand work to other coding agents from Pi Roam: Claude Code, Codex, OpenCode and Antigravity, each with its own agent loop, tools and sign-in, run on This device over the Agent Client Protocol in a folder you name.

A **harness conversation** is one of these agents at work in a folder: you, or one of Pi's agents, write to it, and it
answers with its own model, tools, rules and settings, as it would in a terminal. Pi Roam shows what it does, asks
you before it runs what its settings say needs asking, and keeps the conversation.

| Harness     | Runs                                               | Sign in with          | Counts against              |
| ----------- | -------------------------------------------------- | --------------------- | --------------------------- |
| Claude Code | `npx -y @agentclientprotocol/claude-agent-acp`     | `claude auth login`   | your Claude plan            |
| Codex       | `npx -y @agentclientprotocol/codex-acp`            | `codex login`         | your ChatGPT plan or key    |
| OpenCode    | `opencode acp`                                     | `opencode auth login` | the providers you set there |
| Antigravity | `agy acp`                                          | `agy login`           | your Google plan            |

Claude Code and Codex speak ACP through the official adapters, pinned to a version (`harnesses.ts`); `npx` fetches
each once. They drive the Claude Code and Codex installed and signed in on this device. Pi Roam never reads, copies
or stores any harness's credentials.

## Requirements

- The harness on the machine the conversation runs on (This device unless another is named), signed in, and on its `PATH`. For Claude Code and Codex also
  Node's `npx`.
- To run another command: `PI_HARNESS_CLAUDE_CODE_COMMAND`, `PI_HARNESS_CODEX_COMMAND`, `PI_HARNESS_OPENCODE_COMMAND`,
  `PI_HARNESS_ANTIGRAVITY_COMMAND` (a command line, split at spaces), such as a globally installed
  `claude-agent-acp`.

## Use it

- **You:** make a "Harness conversation", pick the harness, name its folder (a full path or `~/…`), and write to it. Model,
  effort and mode appear below the field once the harness first started; they are the ones your account offers.
- **Default models:** OpenCode starts on `opencode-go/deepseek-v4.1-flash` (`model` in `harnesses.ts`); the others on
  their own default. A model the harness doesn't offer is left as it is, with a notice.
- **From a session's composer:** the button before Pi's model picker lists the harnesses. A pick makes a conversation on
  the machine and in the folder the chat works in (the home folder when it has none) and opens it beside the chat; the session's own composer goes on writing to Pi.
- **Pi's agents:** `api("edgardo__harnesses__conversation")` in a script: `make` (with `harness`: `claude-code`,
  `codex`, `opencode` or `antigravity`), `prompt`, `read`, `stop`.

## Who may do what in a conversation

- Sending, stopping, approving and configuring need Use of its machine where the conversation is (Work, for agents):
  the harness edits files and runs commands there.
- Only people approve tool calls and change settings. An agent that prompts a conversation gets `waiting` back and has
  to ask you.
- What asks for approval follows the harness's own settings and the conversation's mode (Claude Code's permission
  mode, Codex's approval preset, OpenCode's agent). Its rules, hooks, skills and MCP servers apply, as in a terminal.

## Limits

- On another machine a harness is reached over Pi's connection to it: macOS and Linux only, with the harness installed
  and signed in there. The `PI_HARNESS_…_COMMAND` variables are read where Pi runs and apply to every machine.
- Conversations take text prompts only. The harness reads files in the folder itself.
- A harness process ends after five idle minutes, and when the plugin reloads or Pi stops; a turn running then is cut.
  What it said until about two seconds before is kept, and the conversation says that it was cut. The next message
  resumes the session (`session/resume`, or `session/load` for a harness that only loads).
- A question shows what the harness says of the call. Where it gives no input and no change (Codex leaves out very large
  diffs), the question names the files and says that there is no more.
- The last 1,000 lines of a conversation are kept here. Deleting one here leaves the harness's own history in place.
- This plugin leaves the Claude Code and Antigravity model providers (`edgardo.claudecode`, `edgardo.antigravity`)
  alone: they put those models in Pi's own picker, with Pi's tools.

## Add a harness

Any agent that speaks ACP over stdio: add its entry to `HARNESSES` in `harnesses.ts` (id, title, command line, what to
install, how to sign in, whose plan it uses).

## Develop

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

```text
harnesses.ts           the harnesses: their commands, sign-ins and plans
contract.ts            the conversation kind
acp/acp.ts             one harness process: JSON-RPC over stdio
acp/launch.ts          starts a harness's program, here or on another machine
acp/run.ts             one conversation: its session, turns, questions and lines; knows nothing of Pi
runs.ts                the running conversations, alive as long as the plugin
store.ts               the stored ones
server.ts              what a conversation is for a caller, and the This device check
worker.ts              the agents' tools
web.tsx, conversation-*.tsx   the page
test/fake-acp.mjs      the scripted ACP agent the tests run
```

The conversation's ACP client began as the Antigravity conversation of `edgardo.antigravity`.
