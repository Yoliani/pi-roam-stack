# Pull requests

The GitHub pull request of each session, in Pi Roam: its status in the sidebar and under the message box, and the whole pull request in a tab beside the chat.

- **Under the message box** stands its number and status, such as `#123 Waiting for review`. A press opens the tab. With several, `+2` lists them all; it turns red when another has failed checks or conflicts, yellow when changes are requested.
- **The badge** says its number, its state (open, draft, merged, closed) and its checks (passed, failed, running; conflicts show as failed). `+1` means the session has more than one. A click opens the tab. The Machines sidebar (`edgardo.machines`) draws it under each session's name.
- **The tab** has the description, checks, reviews and conversation, and the changed files with their diffs. It is also in a session's "+" menu. It reads again every minute, every 20 seconds while checks run, and on Refresh. **Open in DiffsHub**, beside the link to GitHub, shows the diff on [diffshub.com](https://diffshub.com) in a new browser tab; it is there only for public repositories on github.com. **Ask the agent** writes failing checks, conflicts or open review threads in the message box; you send it.

- **Watch** in the tab has news on the pull request wake the session's agent, also with no page open. See [Watch](#watch).

The status is the first of these that fits: merged or closed, checks failed, conflicts, changes requested, checks running, draft, waiting for review, approved, open.

## Watch

Turn on **Watch** in the tab of an open pull request. From then on GitHub is asked once a minute, and the session's agent gets a message when:

- **Checks fail.** A failed check waits up to 10 minutes for those still running, so they come as one. One that fails again after a rerun or a push is told again.
- **Review feedback comes in:** a comment, a review with words or requested changes, or a reply in an open thread. Edits and bare approvals don't count.

What was there when you turned it on is not told: use **Ask the agent** for that. The message names the checks and links the feedback; the agent reads the rest on GitHub.

- **Who can wake it:** the repository's owners, members and collaborators, and bots that review. Other people's comments, and a bot's plain comments, show in the tab only.
- **Your own comments don't**, nor the agent's: both are written with your GitHub account.
- **An automation leaves it alone:** failed checks on a watched pull request are told by the watch only, not also by an automation that [waits for them](#for-automations). If the watch's session can't be reached, they wait for that session.
- **It ends** when the pull request is merged or closed, when you turn it off or take the pull request off the session, and after 10 messages within a day, so an agent and a check can't go round for ever. The last message says so.
- **Each message costs a turn** of the session's agent.
- If GitHub or the session can't be reached (an archived one, for example), it tries again, at last every 15 minutes, and tells then what is new.
- 50 watches at most. It reads the newest 50 comments and reviews, and the newest 20 comments in each of the newest 100 threads.

## For automations

With this repository's [Automations](../pi-roam-automations/README.md#on-github) plugin, 0.3.0 or newer, failed checks and reviews asked of you can start an automation. You set that up there; this plugin only reads GitHub for it, in the loop that Watch runs in.

- **One request for each repository every 5 minutes**, however many automations wait for it: 120 an hour for ten repositories. By GitHub's published rule each should count 1 or 2 of the 5,000 points an account has per hour. A watch costs 60 requests an hour for each pull request.
- **While GitHub can't be read** it waits longer, at last 15 minutes, and tells Automations why.
- Nothing is read while no automation waits, or without that plugin.

## Which pull requests are a session's

1. Its branch's: the branch checked out in the folder the session works in, on whatever machine that is. An open pull request wins over a newer closed one. The default branch has none.
2. The ones linked to it. One is linked by itself when the session's agent runs `gh pr create` or a tool named `create_pull_request`; or paste an address in the empty tab. A command that also lists pull requests (`gh pr list`, `gh api`) links none.
3. The ones its branches had while its agent worked on them, also after another branch is checked out. This is noticed while a page showing the session is open.

The branch's open one comes first, then the other open ones, then those merged or closed. The × in the tab takes one of the last two kinds off.

Sessions that share a folder share its branch, so they show the same pull request. Only a session whose agent worked there keeps it.

## Needs

[`gh`](https://cli.github.com) installed and signed in (`gh auth login`) on the machine this Pi runs on, also for sessions on other machines. GitHub Enterprise works when `gh` is signed in to that host.

## Limits

- Only the Pi's owner sees pull requests: they are read with the owner's GitHub account. Another plugin's server code can have a repository read too, and has to ask itself for whom; Automations does it for the owner alone.
- It reads and never writes to GitHub: no merge, review or comment from here. An agent that Watch wakes works by its own session's rules, and may push.
- Changed words are marked where a line only changed in part; not in lines over 500 characters, in very large changes, or where little of the line is left.
- Files away from the screen are plain text until you come near. Find in page finds their words too; the browser's mark on a word may go as its file is drawn. It finds nothing in folded files, nor in those behind "Show more files".
- The newest 50 comments, reviews and threads, and 100 checks.
- Not for the sessions of other machines' own Pis, which the Machines sidebar lists from there.

## Another sidebar

`plugin("edgardo.pulls").component<{ session: SessionId; working: boolean }>("badge")` is the badge by its name. It draws nothing without this plugin.

## For other plugins

`edgardo.pulls.github`, version 1, is a local object on the server (`contract.server.ts`): `look({ host, owner, repo, event, branch })` answers all failed checks or reviews asked for that are there now. It checks no caller, as only server code reaches it. [How Automations uses it](../pi-roam-automations/README.md#how-it-talks-with-pull-requests).

## Development

`npm install --ignore-scripts`, then `npm run check` and `npm test` (Node 26.15 or newer). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` runs it end to end on a throwaway Pi with a stand-in `gh` and takes pictures.

The line under the message box, the statuses and the detection of opened pull requests are adapted from Martin Gratzer's [pull-request plugin](https://github.com/mgratzer/pi-roam-plugins) (MIT, see [LICENSE](LICENSE)). Watch follows ideas of Igor Warzocha's [GitHub Watch](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/roam/plugins/github-watch) (MIT).
