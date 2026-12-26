# Antigravity

Use Google Antigravity in Pi Roam through your installed, signed-in `agy`: its models in the model picker, working with Pi's tools, and separate conversations with Antigravity's own agent.

- **In the model picker:** choose an "(Antigravity)" model and use Pi as usual.
- **As its own agent:** an "Antigravity conversation" is Antigravity with its own tools in a folder you name.

Both run the unmodified `agy` over the [Agent Client Protocol](https://antigravity.google/docs/cli/acp/) and count
against your Google plan.

## Requirements

- The [Antigravity CLI](https://antigravity.google/docs/getting-started) on the machine Pi Roam's server runs on and on
  its `PATH` (or `PI_ANTIGRAVITY_COMMAND` naming it). Written against `agy` 1.6.1.
- Signed in: `agy login`. Pi Roam never reads, copies or stores its credentials.

## Use it

- **You:** pick a model, or make an "Antigravity conversation", name its folder (a full path or `~/…`), and write to it. Model, thinking level
  and mode appear below the field once `agy` first started; they are the ones your account offers.
- **Pi's agents:** `api("edgardo__antigravity__conversation")` in a script: `make`, `prompt`, `read`, `stop`.

## Who may do what in a conversation

- Sending, stopping, approving and configuring need Use of This device where the conversation is (Work, for agents):
  Antigravity edits files and runs commands there.
- Only people approve tool calls and change settings. An agent that prompts a conversation gets `waiting` back and has
  to ask you.
- What asks for approval follows your Antigravity settings and the conversation's mode. Rules, hooks, skills and MCP
  servers of `~/.gemini` and of the folder apply, as in a terminal.

## How the model provider works

Antigravity runs its own agent loop for a whole turn. Pi's tools reach it as an MCP server on this machine's loopback,
behind a random token. When it calls one, the call stays open, Pi runs the tool under its own rules and shows it, and
the next request goes on with the same turn.

- Antigravity gets Pi's instructions added to its own.
- Its session starts in an empty scratch folder. Its own tools are refused whatever they would have to ask for, so files
  and commands go through Pi. Commands you allowed in Antigravity's own settings don't ask, and its web search works.
- It gives an MCP call up after three minutes. A tool that takes longer is answered "still running", and Antigravity
  waits on with `wait_for_pi_tool`.
- Its session remembers the conversation, so a request sends only what is new. After an edit, a branch, a compaction, a
  Stop or a restart, a new session gets the conversation retold as text, without the images of earlier messages.

**Terms.** Antigravity's [terms](https://antigravity.google/terms/) permit running the unmodified harness through ACP and
configuring it with MCP servers and prompt extensions, and forbid making it "a raw model proxy for an external agent
loop". Here the loop stays Antigravity's. That is this plugin's reading: Google hasn't confirmed it.

The idea of holding tool calls open comes from [pi-antigravity](https://github.com/Rahularya01/pi-antigravity) (MIT,
Rahul Arya).

## Limits

- `agy` runs on This device. In the model picker, Pi's tools still work wherever the session does.
- Conversations take text prompts only. Antigravity reads files in the folder itself.
- An `agy` process ends after five idle minutes, and when the plugin reloads or Pi stops; a turn running then is cut.
  A conversation keeps what it said until about two seconds before and says that it was cut. The next message resumes
  the session.
- Models have no price here, and their output limit is an assumption (64,000): `agy` tells neither.
- The last 1,000 lines of a conversation are kept here. Deleting one here leaves Antigravity's own history in place.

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
contract.ts            the two kinds: the model provider and the conversation
agy/provider.ts        the model provider's requests on a session's worker
agy/session.ts         one of Pi's conversations in Antigravity: its session and the turn under way
agy/bridge.ts          Pi's tools as an MCP server
agy/transcript.ts      what of Pi's transcript a prompt carries
agy/model.ts           the models `agy` offers
provider-server.ts     the provider's one thing and its catalog
agy/acp.ts             one `agy acp` process: JSON-RPC over stdio
agy/run.ts             one conversation: its session, turns, questions and lines; knows nothing of Pi
runs.ts                the running conversations, alive as long as the plugin
store.ts               the stored ones
server.ts              what a conversation is for a caller, and the This device check
worker.ts              the agents' tools
web.tsx, conversation-*.tsx   the page
test/fake-agy.mjs      the scripted `agy acp` the tests run
```
