# Checklist

Your agent lists the steps of longer work and keeps the list current. You see how far it is without scrolling, and you can change the list too.

![A chat with the line "3 of 7, Run the tests" above the message box](docs/line.png)

## What you see

- **A line above the message box**: how many steps are done, and the one in progress. It stands in Pi's own row there, beside the subagents and Share. No list, no line.
- **The whole list**, when you press the line. On a phone it fills the screen, and Back closes it.
- **Small lines in the chat** where the list changed. The list itself is only in one place.

![The open list with done, running, blocked and open steps](docs/list.png)

The mark moves only while an agent of this session works. When the agent has stopped, failed or finished its turn with a step in progress, the line says **Paused**. When a question of the agent waits for you, it says **Waiting for you**.

![A paused step, and a step you added](docs/paused.png)

## What you can do

- **Tick off** a step with its mark, or set it back to do.
- **Press a step's words** to reword it, move it up or down, or remove it. Enter saves, Escape leaves it as it was.
- **Add a step** below the list.
- **End list** when what is left isn't wanted any more.

The agent reads your changes at its next step, as a message from you, once. You don't wake it: if it rests, it reads them together with your next message. What you do and take back within a moment isn't told.

Whoever may write in the chat may change the list. Whoever may only read the chat may only look.

If you and the agent change the list at once, both changes hold. Where both change the same thing about the same step, yours stands, and the agent is told so.

## New work

When a list is finished and the agent starts another, the last one goes to **Earlier lists**. A session keeps five of them. If the agent starts a new list before the old one is finished, the open steps you added come along.

## Agents

| Tool | What it does |
| --- | --- |
| `edgardo__checklist__tools__set` | Starts a list, or adds steps to it. Answers their ids: "Steps 1-7." |
| `edgardo__checklist__tools__change` | Changes one or several steps by id. Answers "3 of 7 done." |
| `edgardo__checklist__tools__read` | Reads the list, from a script |

The tools tell the agent to use a list only for work of three or more steps, to mark steps as they happen, and to call a step done only when it checked it. A model may still not do so: the list shows what the agent says, not what is proven.

They add about 390 tokens to each request, measured with a GPT tokenizer. The list isn't sent with each request. After a compaction or a handoff, the agent gets it once, about 100 tokens for seven steps.

Subagents have no part in the list: they report to the main agent, which keeps it. While a subagent works, the step in progress counts as worked on.

**Turn it off** for a place under **Agent tools**, **Checklist**. A list that is there stays, and you can still end it.

## What is stored

The list, the last five and what the agent wasn't told yet, in the session's own store. They go when the session is deleted.

## Limits

- At most 50 steps, 200 characters each. One level: no steps within steps.
- It doesn't say how long a step took. An agent marks steps late or several at once, and may rest for hours in between, so the time would often be wrong.
- The line wraps Pi's Share button. If another plugin replaces that button, the line may not show.
- The line shows in the coding app's chat, not where a session is shown without it.

## For other plugins

`contract.ts` has `SessionChecklist`. Its `progress` says `{ done, total, step, isOver }`, or `null` without a list, to whoever may read the chat. The session's worker answers, so asking a sleeping session starts its worker.

## Where the idea is from

[pi-roam-checklist](https://github.com/utsengar/pi-roam-checklist) by utsengar: a list of steps that an agent keeps current, drawn in the chat. This plugin is written anew and has none of its code.

## Develop

[CONTRIBUTING.md](../../CONTRIBUTING.md) says how to set up and check.

| File | What it is for |
| --- | --- |
| `book.ts` | Every rule of the list, as plain functions |
| `book-doc.ts` | Where it is stored, what people may do, how the agent is told |
| `tools.ts`, `worker.ts` | The agent's tools, and the list after a compaction or a handoff |
| `line.tsx`, `steps.tsx`, `on-page.ts` | The line, the list, and whether anybody works |
