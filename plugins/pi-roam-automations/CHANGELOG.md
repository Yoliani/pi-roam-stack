# Changelog

## [0.5.0]

- **The sidebar's rows have a new shape:** My automations stands on a quiet tile, with a number when some need a look, and above Secrets.
- Under it is one line at most. A reminder that is due says since when. Else the first automation that failed or stopped is named there, and opens its page.

## [0.4.0]

- **Start the agent only when a command says so**, new in the form for an automation on a clock or every so often. The command runs first. When it gives no reason, no agent starts and no model is used.
- The reason can be that it fails, that it succeeds, that its output differs from the last run's, or that a text is in its output. The agent is told the exit code and the last lines, marked as a program's words.
- **Try the command** runs it once before you save and says whether it would start the agent.
- It runs with your rights, on a machine and in a folder you choose, and only while you may use that machine there: asked at each run. Agents can't set, propose or change one.
- It ends at its time limit with all it started, never runs beside itself, and is not run twice when Pi restarts. After 3 times in a row that it could not be run, the automation pauses.
- The history counts quiet checks in one line, with how the last one ended. Its output isn't kept.
- What you have stays as it is. The stored data gets a new version, so you can't go back to 0.3.0 with it.

## [0.3.0]

- **On GitHub**, a new choice under When: an automation runs when checks fail in a repository, or when your review is asked for. Its agent gets names and links. It needs the Pull requests plugin 0.5.0 or newer, and only the Pi's owner can set one up.
- Only what is new counts, each once. Runs are at least 15 minutes apart, what comes meanwhile goes together, and after 10 in 24 hours it pauses and says so.
- The history shows what on GitHub started a run, with links. The list says why an automation can't hear of GitHub.
- Agents can't set or propose these. Your automations, their history and your reminders stay as they are.

## [0.2.1]

- "Remind me tomorrow at 9" is set at once when the last message to the agent is yours, also in the Pi owner's sessions and in those an agent or an automation started. A card asks only when an agent, an automation or a plugin wrote last, or somebody who may not write there. Nothing changes for automations.

## [0.2.0]

- **Reminders**: say what and when, once or repeating, and it shows in the sidebar and on My automations until you press Done, In 1 hour or Tomorrow. No agent, session or model runs for one.
- A reminder that is due shows with how many there are: in the sidebar, open or collapsed, on a phone in the title bar, and there in every other app of Pi. Those missed while Pi was off come as one, with the time it was first due.
- Agents can set one for the person who asks ("remind me tomorrow at 9 to call the bank"), with a link to that session. Where it isn't certain who asked, they show a card, and one press sets it.
- **New reminder** in the command menu.
- Your automations, their history and the tools you switched off stay as they are. Three more switches under Agent tools are on at first.

## [0.1.3]

- Says to the Tidy plugin, if you have it, which sessions an automation is still to wake: it archives none of them.

## [0.1.2]

- **My automations is one row in the sidebar**, an icon and its name, above the captains. It still says how many need a look. The list and **New automation** are on its page.

## [0.1.1]

- A new session is archived once its run is done. The result stays in the history, with **Restore and open**. A session that asks something, that somebody wrote in, whose agent used a terminal, or in which something still runs or is to come, stays, and the history says why.
- **Archive finished sessions** switches that off for an automation. It is on for new ones and for those you have.
- At most 20 new sessions in 24 hours, instead of 50.
- The day's count of new sessions holds when automations are removed, made anew or edited.
- What an agent sets for its own session runs at least 15 minutes apart, all of it together. It can't undo what you paused, or go around it.
- Agents set automations by themselves only when a person asked them, in a session that person certainly started; elsewhere, and always in the Pi owner's sessions, they propose. At most 100 count as yours, and one more is refused.
- An agent's proposal shows the machine, folder, provider and thinking level, the whole task with its length, and marks characters you couldn't see. Two people can't approve the same one.
- A run is found while it goes on whatever the clock did, so none starts beside it and Stop ends it.
- A run that asked something keeps waiting when somebody chats in its session.
- An automation removed or stopped while its task is on the way sends nothing.
- An automation pauses at once when its model is gone, and when you may not use the place's default machine.
- The form keeps still while the next runs load, and a proposal can be approved only once all it runs with is shown.
- A run whose agent handed work to subagents ends with what it says after them, not before.

## [0.1.0]

- My automations: tasks that run once, every so often, or on a clock in a time zone, made on a page of their own.
- Each run wakes a session you have, or starts a new one in the project, folder and machine you choose, on the model you choose.
- A history of each: state, result, model and a link to the session. Run now, stop, pause, resume, edit and remove.
- The sidebar shows first what waits for an answer, failed or stopped.
- Rights are asked again at every run. An automation pauses, and says why, when they are gone, after three failures in a row, or at 50 new sessions in a day.
- Agents set automations for their own session, and propose others, which a person approves.
