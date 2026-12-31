# Changelog

## [0.5.1]

- The row under the message box keeps to its one or two tidy lines wherever the box is narrow, also beside a sidebar or an open tab on a tablet or a small window. It took three or four there.
- On a touch screen the list behind `+2` has rows a finger can hit, and each title has a line of its own over the number and the status: with a long status hardly a letter of it was left.
- The number and the `+2` under the message box are easier to hit with a finger.

## [0.5.0]

- **Automations can wait for GitHub.** With the Automations plugin 0.3.0 or newer, failed checks and reviews asked of you start one. This plugin reads the repository for it, once every 5 minutes.
- Failed checks on a pull request you watch are told by the watch alone.
- Nothing changes without that plugin, or while no automation waits for GitHub.

## [0.4.0]

- **Open in DiffsHub**, beside the link to GitHub: the pull request's diff on diffshub.com, in a new browser tab. Only for public repositories on github.com.
- Large pull requests open and scroll quickly: only the files near the screen are drawn line by line. The others stand there as plain text, so finding in the page and copying still reach them.
- The words that changed within a changed line are marked, with a stronger colour and a line under them.

## [0.3.1]

- On a phone the row under the message box takes one line where it fits, else two tidy ones: a long model name is cut short instead of taking a line of its own, and the figures run from edge to edge.
- Several pull requests stand there without a box around them on a phone.

## [0.3.0]

- **Watch**, a switch in the tab: failed checks and new review feedback wake the session's agent, also with no page open. It ends when the pull request is merged or closed, or after 10 messages within a day.

## [0.2.0]

- The session's pull request and its status under the message box, such as `#123 Waiting for review`; a press opens the tab. With several, `+2` lists them all.
- The pull request worked on comes first: the branch's open one, then other open ones, then merged and closed ones. `+2` turns red when another has failed checks or conflicts, yellow when changes are requested.
- A branch's pull request stays its session's after another branch is checked out, once the session's agent worked on it.
- Every pull request a command opens is linked, not only the last. One a command only mentions, or lists, no longer is.
- A review asked for or given shows also where the branch requires none.
- "Ask the agent" in the tab writes failing checks, conflicts or open review threads in the message box for you to send.
- An address is linked only when GitHub has that pull request.
- What is kept for a session goes when the session is deleted.

## [0.1.0]

- A badge with each session's pull request, its state and checks, for the sidebar.
- A tab with the whole pull request: description, checks, reviews, conversation and files.
- A pull request a session's agent opens is linked to the session.
