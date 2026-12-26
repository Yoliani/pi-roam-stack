# Automations

Tasks that run by themselves: once, every so often, or on a clock ("weekdays at 9:00" in your time zone). Each run wakes a session you have, or starts a new one in a project, folder and machine you choose. Its history says how each run went.

<img src="docs/list.png" width="820" alt="My automations: one paused because its session is archived, one that waits for an answer, one at work and two with their next time">

- **Make one** with **New automation** on the page that **My automations** in the coding app's sidebar opens. Give it a name and a task, and say when and where. The form shows the next three runs before you save.
- **The page** lists first what waits for your answer, then what failed or stopped, then what runs next. The sidebar's row, above the captains, says how many need a look. It is there on a phone too.
- **An automation's page** has its history, with a link to each run's session, and **Run now**, **Stop this run**, **Pause**, **Resume**, **Edit** and **Remove**.
- **It is yours alone.** Nobody else sees it, not even the Pi's owner. The sessions it starts are ordinary sessions of yours: who may see that project sees them.

## When it runs

- **On a clock:** a time on the weekdays you pick, in a named time zone. It keeps its hour when the clocks change. A time the clocks skip comes as much later that day; one they repeat runs once, the first time.
- **Every so often:** from 15 minutes to 90 days, the first run that long after you save.
- **Once:** at a time within the next year.

Runs missed while Pi was off or the computer slept come as one, as soon as it is back. Runs missed while it was paused are not made up for.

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
- The model stands on the list, on its page, in the form and beside each run.

There is no budget in money, and nothing ends a run that goes on for long: **Stop this run** does.

## Each run happens at most once

A time is claimed and stored before anything starts, and every step is stored before the next. After a restart a run goes on from where it was: a task that may have arrived is sent again under the same id, which a session takes once. If Pi stops in the moment a session is being made, nobody can tell whether it was: the run then counts as failed and is not tried again, and an empty session may be left.

## Beside badlogic's Automation

[badlogic/pi-roam-automation](https://github.com/badlogic/pi-roam-automation) gave the idea. The two run side by side: names, tables and tools are apart, and neither knows of the other's schedules. In the sidebar its part is **Automations**, this one's **My automations**.

| | badlogic's Automation | This one |
| --- | --- | --- |
| Who makes one | An agent, in its own session | You, on a page; agents for their own session, or by proposal |
| When | An interval, or once | Also on a clock with weekdays and a time zone |
| Where | The session it was made in | That, any session you may write to, or a new session each time |
| History | The number of runs and the last failure | The last 100 runs: state, result, model, link to the session |
| Rights | Not asked again, as it only wakes its own session | Asked at every run |
| Who sees it | The Pi's owners, all of them | You, yours |
| Reports to a Discord channel | Yes, with its Discord plugin | No |

With both on, an agent has two sets of tools for waking itself. Switch one off under Agent tools if it mixes them up.

## Limits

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
- Webhooks and other events don't start runs yet. `When` (`when.ts`) has room for them as another kind.

## Development

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (Node 26.15.1 or newer). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` makes the pictures on a throwaway Pi; `ALONGSIDE=<folder>` loads another plugin with it.

| File | What is in it |
| --- | --- |
| `when.ts` | When it runs: the clock, the slots, what was missed |
| `store.ts` | The automations and runs; what may happen only once |
| `engine.ts` | The timer, and each run from its claim to its end |
| `run-reader.ts` | What became of a run, read on its session's worker |
| `rights.ts` | What an automation may do now |
| `mine.ts`, `agents.ts` | The people's and the agents' way in, each call checked |
| `wakes.ts` | Says which sessions an automation is still to wake, for the Tidy plugin |
| `proposal.ts`, `proposal-form.tsx` | An agent's proposal and its card |
| `told.tsx`, `hidden.ts` | What a person reads of a task, a place and a model before saying yes |
| `page.tsx`, `form.tsx`, `rail.tsx` | The page, its form, the sidebar's part |

## License

[MIT](LICENSE), which also names the parts that follow badlogic's plugin.
