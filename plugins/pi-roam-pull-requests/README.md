# Pull requests

The GitHub pull request of each session, in Pi Roam: a badge in the sidebar and the whole pull request in a tab beside the chat.

- **The badge** says its number, its state (open, draft, merged, closed) and its checks (passed, failed, running; conflicts show as failed). `+1` means the session has more than one. A click opens the tab. The Machines sidebar (`edgardo.machines`) draws it under each session's name.
- **The tab** has the description, checks, reviews and conversation, and the changed files with their diffs. It is also in a session's "+" menu. It reads again every minute, every 20 seconds while checks run, and on Refresh.

## Which pull request is a session's

1. The ones linked to it. One is linked by itself when the session's agent runs `gh pr create` or a tool named `create_pull_request`; or paste an address in the empty tab. The × in the tab unlinks one.
2. Its branch's: the branch checked out in the folder the session works in, on whatever machine that is. An open pull request wins over a newer closed one. The default branch has none.

Sessions that share a folder share its branch, so they show the same pull request.

## Needs

[`gh`](https://cli.github.com) installed and signed in (`gh auth login`) on the machine this Pi runs on, also for sessions on other machines. GitHub Enterprise works when `gh` is signed in to that host.

## Limits

- Only the Pi's owner sees pull requests: they are read with the owner's GitHub account.
- It reads and never writes to GitHub: no merge, review or comment from here.
- The newest 50 comments, reviews and threads, and 100 checks.
- Not for the sessions of other machines' own Pis, which the Machines sidebar lists from there.

## Another sidebar

`plugin("edgardo.pulls").component<{ session: SessionId; working: boolean }>("badge")` is the badge by its name. It draws nothing without this plugin.

## Development

`npm install --ignore-scripts`, then `npm run check` and `npm test` (Node 26.15 or newer). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` runs it end to end on a throwaway Pi with a stand-in `gh` and takes pictures.
