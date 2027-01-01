# Automations

Tasks that run by themselves, and [reminders](#reminders) for you. A task runs once, every so often, on a clock ("weekdays at 9:00" in your time zone), or [when something happens on GitHub](#on-github). Each run wakes a session you have, or starts a new one in a project, folder and machine you choose. Its history says how each run went.

<img src="docs/list.png" width="820" alt="My automations: one paused because its session is archived, one that waits for an answer, one at work and two with their next time">

- **Make one** with **New automation** on the page that **My automations** in the coding app's sidebar opens. Give it a name and a task, and say when and where. The form shows the next three runs before you save.
- **The page** lists first what waits for your answer, then what failed or stopped, then what runs next. The sidebar's row, above Secrets and the captains, shows how many need a look. Below it, while no reminder is due, the first that failed or stopped is named. Both are there on a phone too.
- **To save turns**, let [a command decide](#a-command-first) whether the agent starts at all.
- **An automation's page** has its history, with a link to each run's session, and **Run now**, **Stop this run**, **Pause**, **Resume**, **Edit** and **Remove**.
- **It is yours alone.** Nobody else sees it, not even the Pi's owner. The sessions it starts are ordinary sessions of yours: who may see that project sees them.

## Reminders

A reminder is for you, not for an agent: a line that shows when it is due, and stays until you deal with it. It starts no agent, no session and no model, so it costs nothing.

<img src="docs/reminders.png" width="820" alt="My automations: two reminders that are due at the top, each with Done, In 1 hour and Tomorrow, the automations below, then the reminders to come. The sidebar shows the first one that is due and how many there are">

- **Set one** with **New reminder**, on the page or in the command menu: what, and when. In 1 hour, this evening (19:00), tomorrow or next Monday at 9:00, or any day and time within a year. Or repeating: a time on the weekdays you pick, in a time zone.
- **When it is due**, the sidebar shows the first below My automations, with since when ("due 9:00", or the day) and, when there are more, how many; collapsed, it shows a bell with the count. Where neither is in sight, as on a phone or in another app, that bell is in the title bar. The page has it at the top. Nothing opens by itself or takes the focus.
- **Done** ends it; a repeating one comes again at its next time. **In 1 hour** and **Tomorrow** (at 9:00, where you are) bring it back then, a repeating one no later than it would come anyway.
- **Missed ones come as one**, whether Pi was off or you didn't deal with them, with the time it was first due.
- **On all your devices** it is the same. If you press on two at once, the first press counts.
- **It is yours alone**, as automations are. At most 100.

Ask an agent: "remind me tomorrow at 9 to call the bank". It is set at once, as yours, when the last message to the agent is yours and you may write in that session, whoever started it. This is looser than for [an agent's automations](#agents), as a reminder starts nothing and is easy to remove. When an agent, an automation or a plugin wrote last, or somebody who may not write there, a card shows it to those who may: one press sets it, for the first who presses. An automation's run that showed such a card waits until it is answered, as with any question. Its words show as plain text, with characters you couldn't see marked.

It keeps a link to the session it was set in. When that is archived or deleted, the reminder still comes and says so. The agent can list and remove only what it set in that session, and no longer once you edited it. A reminder keeps no session from being archived.

The Inbox isn't used for them: a request there ends after 90 days at most or when its place is archived, and keeps its words in the history.

## When it runs

- **On a clock:** a time on the weekdays you pick, in a named time zone. It keeps its hour when the clocks change. A time the clocks skip comes as much later that day; one they repeat runs once, the first time.
- **Every so often:** from 15 minutes to 90 days, the first run that long after you save.
- **Once:** at a time within the next year.

- **On GitHub:** when checks fail or your review is asked for. See [below](#on-github).

Runs missed while Pi was off or the computer slept come as one, as soon as it is back. Runs missed while it was paused are not made up for.

## A command first

An automation on a clock or every so often can run a command first and start its agent only when that gives a reason. A check that stays quiet starts no agent, wakes no session and uses no model.

<img src="docs/command.png" width="820" alt="The form with Start the agent set to Only when a command says so: the command sh health.sh, the folder it runs in, Start it when It fails, Stopped after 1 minute, and what a try of it printed">

Choose **Only when a command says so** under **Start the agent**. Write the command, choose its folder and machine, and say when it starts the agent:

- **It fails:** an exit code other than 0, or its time was up.
- **It succeeds:** exit code 0.
- **Its output differs from the last run's.** The first run only learns the output. One with a time or a counter in it differs every time. The exit code doesn't count, and an output cut off by the time limit is not compared.
- **A text is in its output**, exactly as you wrote it.

The first, second and fourth start the agent at every run for as long as they hold: a site that is down all night costs a turn each time.

**Try the command** runs it once, before you save. It shows how it ended and what it printed, and says whether that would start the agent. **Check now** on the automation's page does what a run does when its time comes.

**What the agent gets:** your task, the exit code, and the last 30 lines of the output, 4,000 characters at most. Each line is marked as a program's words, with characters you couldn't see written out, and the agent is told that they are no instructions. That mark helps an agent; it can't promise that a model heeds it. The command itself is not told: name it in the task if the agent should run it again.

**The output may hold secrets.** When the agent starts, those last lines go to its model's provider and stay in its session, for all who may read that. Pi stores them only until the agent has them. Of a quiet check only the exit code and how long it took are stored, and for a difference a fingerprint (SHA-256) of the output. The command is stored as you wrote it, so don't write a password in it.

### Who may set one

**A person with Use on that machine, in the place of the automation's sessions**, such as an Editor of the project. That is whom Pi lets open a terminal there and type, so nobody can do more with a command here than they could by hand. What is new is that it runs with nobody watching. So it is asked at every run, and the automation pauses, with the reason, once that right is gone.

- It acts for you, and runs as the account Pi runs as on that machine, like Pi's own terminals.
- **Agents can't set, propose or change one**, and what an agent set for its own session can't have one. But a command that starts a script runs what is in it by then: an agent that may write in that folder can change that.
- The folder and machine are those you chose. They don't follow the session or the project's defaults.

### What bounds it

- **A time limit**, 10 seconds to 10 minutes, 1 minute unless you choose another. It ends the command with all it started. If Pi is off then, the machine ends it 10 seconds later.
- **2 MB of output.** One that prints more is ended. Pipe it through `tail` if you need only its end.
- **At least 15 minutes between two runs**, as for all. While a command or the agent it started goes on, the next run is left out. At most 8 commands run at once in the whole Pi; the others wait.
- **3 times in a row that it could not be run** pause the automation: the machine is away, the folder is gone, or nobody knows how it ended.
- **What it leaves running ends with it.** Only a program that starts a session of its own (`setsid`) gets away.
- **A restart of Pi** doesn't stop it: Pi finds it again and takes its result. If it can't be found, that run has failed and isn't tried again.

It has nothing to read, so a question ends it or waits for the limit. It sees a terminal without colours and pagers. Checks that stay quiet one after another are one line in the history, with how many there were and how the last one ended.

## On GitHub

An automation can wait for one of two things in a repository you name:

- **Checks fail** on its default branch or an open pull request, or only on a branch you name.
- **Your review is asked for** on a pull request, by name. A review asked of a team of yours doesn't count.

<img src="docs/github.png" width="820" alt="The form with When set to On GitHub: Checks fail or My review is asked for, the repository acme/shop, and an empty field for only one branch">

Choose **On GitHub** under **When**, say what and where, and create it. Pi looks at the repository at once and refuses, with the reason, when it can't read it.

**It needs** this repository's [Pull requests](../pi-roam-pull-requests/README.md) plugin, 0.5.0 or newer, and `gh` signed in on this Pi's machine. Without the plugin the form says so, and one that is there already says that it hears nothing. All other automations work without it.

**Only the Pi's owner** can set one up, because GitHub is read with the owner's account. For anybody else the form doesn't have it and Pi refuses it. It is asked again each time GitHub is read and at each run. Agents can't set, propose or change one.

- **Only what is new counts.** What is there when you create, resume or point it elsewhere is known. Each failed check and each request starts a run once at most, also after a restart. One that fails again after a rerun is new.
- **It looks every 5 minutes.** A failed check waits up to 10 minutes for those still running. Runs are at least 15 minutes apart; what comes meanwhile, or while a run goes on or waits for you, goes into the next one together.
- **After 10 runs in 24 hours it pauses.** The last run's agent is told to say so, and My automations shows it. **Resume** starts the count anew.
- **After a pause of Pi** what happened in the last 3 days comes as one run. Older things don't.
- **Each run costs a turn** of its agent. Looking costs no model anything.

**What the agent gets:** the names of the checks, the pull request's number and title or the branch, who asked for the review, and links. Others can write these names, so they stand in quotes, with characters you couldn't see written out, and the agent is told that they are no instructions. No log, comment or code is in it: the agent reads those with `gh`, by its session's own rules.

**What doesn't start a run:**

- What your own GitHub account does, such as asking you for a review. Your agents use that account too.
- Pull requests from forks whose author may not write in the repository: anyone can open one and have its checks fail.
- A check that was cancelled, or that waits for somebody.
- A failed check on a pull request that a session [watches](../pi-roam-pull-requests/README.md#watch): the watch tells that session, and the automation leaves it alone, also once the watch ended.

**A loop is possible with failed checks.** When the agent pushes and its push fails, that is a new failed check. GitHub shows no difference between your push and your agent's, so what ends it is the pause after 10 runs. Say in the task whether it may push.

**When GitHub can't be read**, because `gh` is missing or signed out, or GitHub allows no more requests, it tries again by itself, at last every 15 minutes, and says why in the list. When the repository isn't there three times in a row, it pauses.

## What becomes of the sessions

A new session is archived once its run is done, so they don't pile up in your sidebar. The result stays in the history, and **Restore and open** beside it brings the session back. A restored one isn't archived again. Nothing is ever deleted.

<img src="docs/form.png" width="820" alt="The form of an automation, with the switch Archive finished sessions on">

**Archive finished sessions** in the form switches this off for an automation. Only sessions the automation made itself are archived, never one you chose, and none whose run failed, was stopped or waits for you. A session also stays, and the history says why, when:

- its answer ends by asking something (a question mark in the last two paragraphs), or a question or approval in it is still open;
- anybody but its own agents wrote in it since the run began;
- its agent, or a subagent, used a terminal: archiving would end what runs there;
- something still runs in it, such as a subagent, or is to wake it later, such as another automation of yours;
- you may not archive it where it stands now, Pi refused, or Pi stopped in the middle.

While somebody has it open, it waits until they leave. It is tried once: what was left stays yours to archive.

## Agents

- **For their own session** agents set automations with tools, without asking: they only wake the session they were set in. At most 10 per session, and all of them together at least 15 minutes apart: one that comes sooner is put off. They stand under My automations of everyone who may write to that session, who can change or remove them.
- **What you pause stays paused.** The agent can't resume, change or remove it, and sets nothing new in that session until you resume or remove it. The same goes for one paused after failures.
- **Only when a person asked, in a session a person certainly started.** In one that an automation, an agent or a plugin started, such as a captain's crew, an agent can only propose, and so when the last message to it is an agent's, an automation's or a plugin's. Otherwise runs could make automations that make more, without end.
- **In sessions of the Pi's owner they always propose.** Pi shows an owner's rights the same way whether they started a session or not, so a plugin can't tell, and in doubt you are asked.
- **For anything more**, such as new sessions or waking another session, an agent proposes one. A card shows all of it, in the chat and the Inbox: when, where, the machine and folder, the model with its provider and thinking level, whether its finished sessions are archived, and the task to its last character. A long one says how long it is and opens with a press. Characters you couldn't see, or that turn the text around, are marked. One card makes one automation, the first approver's. Approve it, and it is yours, with your rights: the agent can't change it afterwards.

The tools can be switched off one by one in a place's Settings, under Agent tools.

<img src="docs/proposal.png" width="820" alt="An agent's proposal in the chat: when, where, model and task, with Approve and Decline">

## Rights

An automation may do what you may do, asked again at each run: write to that session, or start sessions in that place, on that machine, also where the machine is the place's default. If you no longer may, or the session or place is archived or gone, the run fails without starting, the automation pauses and says why. **Resume** works once the cause is gone.

What the agent of a new session may do is what it could in any session you start there.

## What keeps the cost down

- At least 15 minutes between two runs.
- No second run while the last goes on or waits for an answer. The ones left out are counted in the history.
- At most 20 new sessions in 24 hours for all your automations together; then the one that would start the next pauses. Removing or editing automations doesn't start the count anew.
- At most 100 automations of yours, those agents set in sessions you started counted. One more is refused.
- Three failed runs in a row pause it. A model that is gone pauses it at once.
- [A command first](#a-command-first) keeps the agent from starting for nothing.
- The model stands on the list, on its page, in the form and beside each run.

There is no budget in money, and nothing ends a run that goes on for long: **Stop this run** does.

## Each run happens at most once

A time is claimed and stored before anything starts, and every step is stored before the next. After a restart a run goes on from where it was: a task that may have arrived is sent again under the same id, which a session takes once. If Pi stops in the moment a session is being made, nobody can tell whether it was: the run then counts as failed and is not tried again, and an empty session may be left.

## Beside badlogic's Automation

[badlogic/pi-roam-automation](https://github.com/badlogic/pi-roam-automation) gave the idea. The two run side by side: names, tables and tools are apart, and neither knows of the other's schedules. In the sidebar its part is **Automations**, this one's **My automations**.

| | badlogic's Automation | This one |
| --- | --- | --- |
| Who makes one | An agent, in its own session | You, on a page; agents for their own session, or by proposal |
| When | An interval, or once | Also on a clock with weekdays and a time zone, and by GitHub |
| Where | The session it was made in | That, any session you may write to, or a new session each time |
| History | The number of runs and the last failure | The last 100 runs: state, result, model, link to the session |
| Rights | Not asked again, as it only wakes its own session | Asked at every run |
| Runs a command first | No | [If you set one](#a-command-first) |
| Who sees it | The Pi's owners, all of them | You, yours |
| Reports to a Discord channel | Yes, with its Discord plugin | No |

With both on, an agent has two sets of tools for waking itself. Switch one off under Agent tools if it mixes them up. `remind_person` is neither: it shows a person a line and wakes no agent. The Captains plugin's `remind` is a captain's own alarm.

## Limits

- A command needs Pi's helper (pi-env) on its machine, which Pi brings for macOS and Linux. Not on Windows.
- A machine that is away counts as a command that could not be run: a laptop that sleeps through 3 runs pauses the automation.
- Reminders show inside Pi only: no notification of your computer or phone, no sound, no email. With Pi closed you see them when you open it.
- Done can't be taken back, and there is no history of reminders.
- A reminder says of its session what was so when the page last read it: archived meanwhile, the link leads to Pi's own words for that.
- The bell in the collapsed sidebar looks for a part of Pi that has no fixed name for plugins. If a later Pi changes it, the title bar has the bell there too.
- Whether a run waits for a person is known from Pi's questions and approvals. An agent that only asks in its answer counts as done.
- A run that waits behind other work in its session can't be stopped: the session takes it next.
- A question without a question mark ("Tell me which one you want") isn't recognised: such a session is archived. Restore it from the history.
- A session whose agent used a terminal stays even when nothing runs there any more: Pi doesn't tell a plugin.
- What was said in an archived session can't be read until it is restored; the history keeps the first 2,000 characters of the answer.
- A run counts as going on while its subagents work.
- A run that asked something waits until that is answered or closed, also when somebody chats in its session meanwhile.
- If the computer's clock was far ahead for a while, an automation that ran then has its next time that far ahead. Edit its time to set it right.
- Whether a person asked is told by the last message to the agent. One who asked for something else counts too, and so does an older wish of theirs.
- Automations that agents set with 0.1.0 count toward nobody's 100.
- If somebody writes to the session before a run answered, the next answer counts as the run's.
- A restored session or a role given back doesn't resume an automation by itself.
- Of GitHub it knows failed checks and reviews asked for, nothing else. It has no webhook: it asks every 5 minutes.
- It reads the 30 open pull requests that changed last, the newest commit of each, and 100 checks of that. A failure that a newer commit replaced within the 5 minutes isn't seen.
- A run that failed to start isn't tried again, and what it was to tell is not told again.
- Other events, such as new mail, don't start runs.

## Development

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (Node 26.15.1 or newer). Both need Chrome or Chromium: one of the first opens the whole app. `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` makes the pictures on a throwaway Pi, `npm run shots:reminders` those of the reminders, `npm run shots:github` those of automations that wait for GitHub, `npm run shots:commands` those of a command first; `ALONGSIDE=<folder>` loads another plugin with it.

| File | What is in it |
| --- | --- |
| `when.ts` | When it runs: the clock, the slots, what was missed |
| `store.ts` | The automations and runs; what may happen only once |
| `github.ts` | The way to and from the Pull requests plugin, by names alone, and who may have GitHub read |
| `events.ts` | What happened on GitHub: what of it is new, and how an agent and the history are told |
| `engine.ts` | The timer, and each run from its claim to its end |
| `run-reader.ts` | What became of a run, read on its session's worker |
| `commands.ts` | Runs a command in a terminal its machine keeps: its limits, its end, and how it is found again |
| `checks.ts` | What of a command's end starts the agent, and how the agent is told |
| `command-part.tsx` | The form's part for a command, with its try |
| `rights.ts` | What an automation may do now |
| `mine.ts`, `agents.ts` | The people's and the agents' way in, each call checked |
| `reminder.ts`, `reminder-store.ts`, `reminders.ts` | A person's reminders: what crosses the wire, what is stored, and the people's and the agents' way in |
| `reminder-tools.ts`, `reminder-proposal.ts`, `reminder-proposal-form.tsx` | The agents' tools for them, and the card |
| `reminder-list.tsx`, `reminder-form.tsx`, `due.tsx` | Reminders on the page, their form, and what says elsewhere that one is due |
| `wakes.ts` | Says which sessions an automation is still to wake, for the Tidy plugin |
| `proposal.ts`, `proposal-form.tsx` | An agent's proposal and its card |
| `told.tsx`, `hidden.ts` | What a person reads of a task, a place and a model before saying yes |
| `page.tsx`, `form.tsx`, `rail.tsx` | The page, its form, the sidebar's part |

### How it talks with Pull requests

Neither imports the other. Each declares the other's server object again by its name, and asks Pi's list of plugins first whether it is there and new enough:

| Object | Whose | What for |
| --- | --- | --- |
| `edgardo.pulls.github`, version 1 | Pull requests | `look`: all that is there of one repository now. Asked when an automation is set, resumed or pointed elsewhere |
| `edgardo.automations.github`, version 1 | Automations | `wanted`: what the automations wait for. `looked`: all that is there, passed on every 5 minutes by the loop Pull requests has anyway |

What is new, and when a run comes of it, is decided and stored here in one step. That loop keeps nothing, so a read that is lost or done twice changes nothing. `test/together.test.ts` runs both as they are.

## Credits

That a scheduled command decides whether the agent is woken, by which conditions, and that a first run only learns, follows the schedules of [Superego](https://github.com/githubnext/superego) by GitHub Next (MIT). The idea is theirs; no code of it is here. How a command is run and found again follows this repository's [Shell](../pi-roam-shell/README.md) plugin.

## License

[MIT](LICENSE), which also names the parts that follow badlogic's plugin.
