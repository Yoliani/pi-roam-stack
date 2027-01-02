# Usage

What is left of your coding agents' plan limits, on a ring in the foot of Pi Roam's sidebar.

- **The ring** stands first in the sidebar's foot, with Inbox and Settings at the other end: in the open sidebar, the collapsed one and a phone's drawer. It shows one agent, by its logo, and what is left of that agent's limit that runs out first, with the percent beside it (the collapsed sidebar has the ring alone). It turns yellow from 25% left and red from 10%; its label and tooltip say the percent. A limit that has reset since it was last read is left out.
- **A dot** on it says that another agent has 10% or less left.
- **Which agent** it shows is yours to choose: **Put on the ring** beside an agent's name in the panel. Claude Code at first. The choice follows you to your other devices.
- **A plain ring** means nothing is known of that agent: it isn't installed, not signed in or not read yet. The panel says which.
- **On a page without the sidebar**, such as Home, or where another plugin draws a foot of its own, a button in the title bar takes its place: the logo and percent of the limit that runs out first, of every agent.
- **A press** shows every limit of Claude Code, Codex and Antigravity, what is left of it and when it resets; point at the reset for the day and time. The head says how long ago the limits were read.

Limits are read every five minutes while a page is seen, each minute while the panel is open, and on Refresh.

## Where the numbers come from

Each agent's own CLI, on the machine this Pi runs on, with the sign-in it already has. No prompt is sent, so a read uses nothing of the limits. The plugin never reads a credential.

| Agent | Asked with | Sign in with |
| --- | --- | --- |
| Claude Code | `claude -p` in stream-json mode, the `get_usage` control request | `claude auth login` |
| Codex | `codex app-server`, `account/rateLimits/read` | `codex login` |
| Antigravity | `agy usage --json` | `agy` |

An agent whose CLI isn't installed doesn't show, unless the ring shows it.

## Limits

- Only the Pi's owner sees the ring and the button: the numbers are of the owner's accounts.
- One account per agent: the one its CLI is signed in to on this machine. Other machines' sign-ins aren't read.
- Claude Code's `get_usage` and Codex's app-server are not stable interfaces. A release that changes them shows "Couldn't read the limits" or "Update its CLI" until `parse.ts` follows.
- OpenCode isn't here: its CLI reports what was spent (`opencode stats`), not a plan's limits.
- Pi has no place in the foot for a plugin. The ring is put first in the foot's row, found by Pi's `data-coding-*` attributes. If a Pi update renames them, the button in the title bar is back.

## Development

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (Node 26.15.1 or newer). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` runs it end to end on a throwaway Pi with stand-in CLIs and takes pictures.
