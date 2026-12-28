# Changelog

## [0.1.3]

- With the Machines sidebar from 0.7.0, the rule never archives a session you snoozed, nor one that is back and that you haven't opened yet. Once you open it, its days count from its return and not from before the snooze.
- The list, the rule's preview and an agent's proposal say "Snoozed until …" of such a session, and it isn't ticked. You can still archive it.
- While the snoozes can't be read, the rule archives nothing and says why.

## [0.1.2]

- With the Machines sidebar 0.4.0, whose lists end in "12 older" with the archived sessions among them, the row "24 done" goes. **Rule and history** is at the end of each of those lists and in the menus of Projects and Chats.
- **Archive finished sessions…** is in that sidebar's menu of Chats too.

## [0.1.1]

- A session in which the [Shell](../pi-roam-shell/README.md) plugin has a command running in the background counts as working and stays. While Shell doesn't answer, no session counts as finished.

## [0.1.0]

- **Archive finished sessions…** on a project, on a machine (with the Machines sidebar from its 0.3.2) and on the page Finished sessions: a list that says why each session is offered or left out, then archives those ticked. **Undo** restores exactly those.
- One row in the sidebar, "24 done", holds what you archived: a press on one restores and opens it.
- Automatic archiving, off until you turn it on: sessions with nothing new for 7 days, or as many as you say, in all your projects or chosen ones. It shows what it would archive before you turn it on.
- A history of what was archived, when and by whom, with Restore.
- **Keep: never archive** in a session's menu.
- Agents can list sessions that look finished and propose some; a person decides on a card.
