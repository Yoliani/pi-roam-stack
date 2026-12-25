# Captains

A captain is a long-lived agent that gets work done through a crew of sessions, after [Capy's](https://docs.capy.ai/captains). It has a section of its own in the coding app's sidebar.

- **Make one** with the **+** beside Captains, or "New captain" under New. Say what it is for, pick the machine and folder it runs on, and its model. It starts right away; with no purpose given, it waits for your message.
- **Its face** is one of twelve drawn animals or your own picture: choose it in the form, or press the face at the top of its screen. A picture is cut to its middle square and made small (128 px) in your browser before it is kept.
- **Its row** opens its chat. Under its name: a question it or its crew waits on you for, else the session at work, else what it is for. The arrow at its end folds its crew open, with the number going on. Finished sessions stand below them behind "N done", with those the captain archived: a press on an archived one restores and opens it.
- **Needs you**: above the message box stands what the captain or a session of its crew waits on you for. Press it to answer them all in one place.
- **Its crew** is every other session in its place. The captain starts them, each with a brief of its own. A session you make there, or move there with **Move…**, joins; one moved out leaves.
- **Reports come by themselves.** Each time a crew session ends a run, its answer goes to the captain as a message and wakes it.
- **Reminders** wake the captain later or again and again: "every weekday, look at the open PRs".
- **Documents**, linked at the top of its screen: *Plan* (its own notes), *Rules* (how you want it to work) and *Crew rules* (what every crew session reads in each request). Say "from now on…" in the chat, or edit them yourself.
- **An agent can make a captain** where it has Editor: "make a captain for the docs on build-box".

## Machines

The captain's folder, files and commands are on the machine you pick: This device, an SSH host or a Radius machine. Crew sessions start on the same machine and folder unless the captain names others, and only on machines the captain itself may work on. Change the machine later in its chat's footer (the captain) or in its place's Settings, Session defaults (new crew).

The agent itself runs in this Pi's server, as every session does: while this Pi is off or asleep, its captains rest, and go on once it is back.

## Built on Pi Durable

A captain's chat is an ordinary session, so its transcript and a run under way are kept by Pi Durable and resume after a restart. The plugin adds three Durable tasks: a reminder (a stored sleep), a report (made in the last step of the run it is about) and its delivery (a background task that tries again for about two and a half hours while the server can't take it).

A run that *failed* or was *stopped* has no last step in Durable, so its report is stored right after it ended: only if this Pi stops in that very moment is the captain not told.

## Not here

Capy's budgets and swarm proposals, goals with charts, issues, pull request tracking, Slack and emoji reactions.

## For agents

`edgardo__captains__captain__make` makes a captain. In the captain's chat, `edgardo__captains__crew__`: `start`, `send`, `read`, `stop`, `archive`, `list`, `describe`, `remind`, `reminders`, `forget`. The server checks each call: only the captain's own agent directs the crew, only a crew session reports.

## Develop

`npm install --ignore-scripts`, then `npm run check` and `npm test` (Node 26). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` takes pictures of a throwaway Pi.

```text
contract.ts      the captain place and its crew thing
captain.ts       making one; crew.ts what each caller may do; members.ts who is in a crew; store.ts the rows
worker.ts        what a session's agent gets; tools.ts, reports.ts, reminders.ts, texts.ts (the prompts)
web.tsx          faces.ts, face-picker.tsx, requests.ts (who waits for you), composer.tsx (the message box and Needs you), rail.tsx, captain-screen.tsx, captain-make.tsx
```
