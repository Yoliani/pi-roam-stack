# Usage

What is left of your coding agents' plan limits, on a button in Pi Roam's title bar.

- **The button** shows the limit that runs out first, of every agent: its logo and the percent left. It turns yellow from 25% left and red from 10%. A limit that has reset since it was last read is left out.
- **A press** shows every limit of Claude Code, Codex and Antigravity, what is left of it and when it resets; point at the reset for the day and time.

Limits are read every five minutes while a page is seen, each minute while the panel is open, and on Refresh.

## Where the numbers come from

Each agent's own CLI, on the machine this Pi runs on, with the sign-in it already has. No prompt is sent, so a read uses nothing of the limits. The plugin never reads a credential.

| Agent | Asked with | Sign in with |
| --- | --- | --- |
| Claude Code | `claude -p` in stream-json mode, the `get_usage` control request | `claude auth login` |
| Codex | `codex app-server`, `account/rateLimits/read` | `codex login` |
| Antigravity | `agy usage --json` | `agy` |

An agent whose CLI isn't installed doesn't show.

## Limits

- Only the Pi's owner sees the button: the numbers are of the owner's accounts.
- One account per agent: the one its CLI is signed in to on this machine. Other machines' sign-ins aren't read.
- Claude Code's `get_usage` and Codex's app-server are not stable interfaces. A release that changes them shows "Couldn't read the limits" or "Update its CLI" until `parse.ts` follows.
- OpenCode isn't here: its CLI reports what was spent (`opencode stats`), not a plan's limits.

## Development

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (Node 26.15.1 or newer). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` runs it end to end on a throwaway Pi with stand-in CLIs and takes pictures.
