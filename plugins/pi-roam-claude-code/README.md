# Claude Code

Use your Claude subscription in Pi Roam by routing Claude model requests through the Claude Code CLI.

Pi Roam keeps conversation history, tools and approvals; the Claude Code CLI (`claude -p`) only talks to the model and
runs no tools itself. The provider is a port of [earendil-works/pi-claude-code](https://github.com/earendil-works/pi-claude-code)
to a Pi Roam plugin.

## Requirements

- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed on the machine Pi Roam's server runs on and on
  its `PATH` (or `PI_CLAUDE_CODE_COMMAND` naming it):

  ```sh
  npm install -g @anthropic-ai/claude-code
  ```

- A Claude subscription logged in with Claude Code: `claude auth login`.

Pi Roam never reads, copies or stores Claude Code's credentials; Claude Code resolves its own login for every request.

## What it adds

- **The model provider** `Claude Code` (`edgardo.claudecode.provider`): one thing in Pi, made by the plugin when it starts
  and kept under a key. Its models are the account's catalog as Claude Code lists it (the shipped fallback list when
  discovery fails, none while logged out). "Refresh models" reads the catalog again.
- Requests stream through `claude -p --output-format stream-json`: the worker facet contributes the kind's request code
  (`ModelProviderCode`), the server facet its status, models and each model's pi-ai definition (`ModelDefinitions`).

Nothing here signs in or out: Claude Code manages its own login (`claude auth status`, `claude auth login`).

## Notes

- **Billing:** requests count against your Claude subscription's usage quota, as any other Claude Code usage does.
- **Plan limit:** when it is used up, the error says when it resets. Pi doesn't retry it.
- **Process:** after an answer without tool calls, its Claude Code process is kept for the conversation's next request,
  up to five minutes after its start and two per worker. Every other request starts a new one.
- **Folders:** each process has a private `pi-claude-code-…` folder in the temporary folder (the system prompt, the tools
  and settings), removed with it; what a killed worker left goes after a day.
- **Prompt cache:** retention is passed through; cache warming starts off (it would re-send a one-token turn per
  request). Change either in the provider's Settings.
- **Tests** build only the server facet through `kindServer` (which imports `server.ts` directly). `pluginFacet` (used by
  `kindServer.giving` and `testPlugin`) cannot build this plugin while `node_modules` lies inside the plugin's own
  folder: chord's build resolves the published API files (`@earendil-works/pi-roam/v1/providers`, `/v1/server/providers`,
  `/v1/worker/providers`) inside `node_modules` under the plugin root. The real Pi builds and loads the plugin (its
  runtime's Pi Roam lies outside the plugin folder).

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

The tests read the `claude` CLI through a fake one (`PI_CLAUDE_CODE_COMMAND` pointing at a script in a temp dir).

```text
plugin.json            plugin manifest (edgardo.claudecode)
plugin.ts              the maker of the plugin's names
contract.ts            the model provider kind (edgardo.claudecode.provider) and its provider/API ids
messages.ts            the plugin's texts
server.ts              the thing in Pi, the catalog from Claude Code, ModelDefinitions
worker.ts              the kind's request code (ModelProviderCode)
claude-code/           ported from earendil-works/pi-claude-code: claude-cli, transcript, turn-relay, stream,
                       model-catalog, billing, native-types, env, inert-mcp.mjs, provider
test/server.test.ts    the server facet against a fake claude CLI
test/requests.test.ts  requests through fake-claude.mjs and a fake Anthropic API on this machine
```
