# Tidy

Archives finished sessions: by hand from a list, by a rule of your own, or when an agent proposes it. An archived session leaves the sidebar and keeps everything. You can restore it at any time.

## By hand

Choose **Archive finished sessions…** in a project's menu, with this repository's [Machines sidebar](../pi-roam-machines-sidebar/README.md) also in the menu of Chats (from 0.4.0) or in a machine's **+** (from 0.3.2, grouped by machine), or on the page **Finished sessions**. The list has three parts:

- **Finished**, ticked: nothing speaks against these.
- **Look first**, not ticked, each with why. Tick one to archive it all the same.
- **These stay**: they can't be archived from here.

At first it shows what had nothing new for a day. Each session is looked at once more right before it is archived. One in which something new turned up stays, and the window says so. **Undo** restores exactly those of that press.

With the [Machines sidebar](../pi-roam-machines-sidebar/README.md) from 0.4.0 they stand among the older sessions at the end of each list, and **Rule and history** is there and in the menus of Projects and Chats. Without it, or with its groups by machine, the sidebar has one row for them, such as "24 done". Open it and press a session to restore and open it.

## By a rule

On the page **Finished sessions**, turn on **Automatic archiving**. Say after how many days without anything new (7 at first), and whether for all your projects or chosen ones. The page shows what would be archived now before you can turn it on.

The rule looks two minutes after this Pi starts and then every hour, with your rights as they are then. A session that you restore, or that comes new to where the rule looks, has all its days before it again. The history below says what was archived, when and by whom; the newest 1,000 are kept.

## What is never archived by the rule

| Reason | By hand |
| --- | --- |
| It works, or something is queued or runs in the background: a subagent, or a command of the [Shell](../pi-roam-shell/README.md) plugin | Never |
| It is a captain's chat or in its crew | Never |
| You may not archive it there | Never |
| You marked it **Keep: never archive** | Never |
| It waits for an answer or an approval | You can tick it |
| It failed, whether you looked or not: Pi doesn't record that | You can tick it |
| It has an answer you haven't seen | You can tick it |
| It is pinned, or open on somebody's page | You can tick it |
| You snoozed it, or it is back and you haven't opened it yet | You can tick it |
| Something is to wake it: a reminder, an automation, a schedule | You can tick it |
| A program runs in a terminal of it, or its agent ever used one | You can tick it |
| It holds a conversation with another coding agent (Harnesses, Antigravity) | You can tick it |
| Its last answer ends with a question | You can tick it |

Archiving stops what runs in a session and closes its terminals. So whatever can't be told counts as a reason to leave it.

## Agents

An agent gets two tools, `edgardo__tidy__tools__list` and `edgardo__tidy__tools__propose`. The first lists sessions that look finished, only those its role lets it see, and says nothing of what you pinned, snoozed or haven't read. The second asks a person with a card: the same list, where you tick what goes. It is archived with your rights, not the agent's. Switch the tools off under **Tidy** in a place's Settings.

To archive a single session it has the right to, an agent uses Pi's own `pi__things__workspace__archive`.

## Limits

- **Automations** says which sessions it will wake from its version 0.1.3. With an older one the rule archives nothing and says why.
- **Shell**, this repository's plugin, says in which sessions it has a command running. If it is there and doesn't answer, every session counts as unsure until it does. A named shell of it with nothing running keeps no session; archiving closes it.
- **badlogic's Automation** tells its schedules to nobody. Tidy leaves every session whose agent ever set, changed or resumed a schedule, also when that is long over.
- **Timers of other plugins** are seen only when they are stored in the session itself, as a captain's reminders are.
- **Terminals:** Pi has no public list of a session's terminals. Tidy asks each machine for the terminals this Pi keeps there and reads the session from the label that Pi's terminals plugin puts on them. That label is not public API. Should it change, a terminal that an agent used is still seen, but one that only a person opened is not.
- **Other machines' terminals** are asked for only right before an archive, so the list may not say so yet. When a machine that a session works on doesn't answer, the session stays. A terminal on another machine that doesn't answer isn't seen.
- **Snoozes** are read from the [Machines sidebar](../pi-roam-machines-sidebar/README.md) from its version 0.7.0. A session counts as snoozed until you open it again, however long ago its time passed. If that sidebar is on but its snoozes can't be read, the rule archives nothing and says so. Without it, or with it switched off, no session counts as snoozed.
- **After a snooze** a session has all its days before it again. The rule notes this at its hourly look, so one snoozed, back and opened between two looks keeps its old days. So does one snoozed and opened while the rule was off.
- **Other people's** pins, marks, snoozes and unread answers are private to them. In a shared project the rule heeds only its owner's.
- **The last look starts the session's worker**, for one session at a time, so a long list takes a while: you can close the window meanwhile. What it finds is remembered until something new is said.
- In Pi's own sidebar the page would stand twice. Tidy hides the row in Pi's tree by Pi's own marker; if that changes, the row is back.
- Sessions of another machine's own Pi are not touched.

## Develop

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (Node 26). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` takes pictures of a throwaway Pi; `ALONE=1` takes them with Pi's own sidebar.

| File | What |
| --- | --- |
| `reasons.ts` | Every reason, and what a tick covers: pure |
| `facts.ts`, `timers.ts`, `terminals.ts` | What the server knows of a session without starting it |
| `snoozes.ts` | What a person snoozed in the Machines sidebar, and whether that can be read |
| `last-look.ts` | What only the session's own worker knows, right before its archive |
| `engine.ts` | The one queue that archives, restores and looks after the rules |
| `store.ts` | The history, the rules, and what a last look found |
| `mine.ts`, `agents.ts` | The people's and the agents' way in |
| `pick-list.tsx`, `archive-sheet.tsx`, `proposal-form.tsx`, `progress.tsx` | The list, its window, an agent's card, and what came of it |
| `page.tsx`, `rail.tsx` | The page, and the sidebar's row and menu items |

## License

[MIT](LICENSE).
