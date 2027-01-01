# Changelog

## [0.18.0]

- **A captain stands in two lines** beside its face, which is as high as both: its name, with the signs it had at the end, and under it how many of its crew work, else what it is for, else that nobody works.
- A crew session that needs you says so once: with the Machines sidebar on its second line, and its first keeps the time.
- Other plugins' server code, such as a phone app's, can ask for captains' faces as images (`edgardo.captains.faces`), as the person it serves.

## [0.17.0]

- **The sidebar's captains stand in one line each:** face, name, then how many of its crew work, or what it is for. The question it or its crew waits on you for is no longer a line of text: a flag at the row's end carries it in its tooltip and opens the session that asks.
- **The heading folds** the whole section, and folded says how many captains there are and what matters most.
- A folded group shows the same signs as the rest of Pi Roam in place of a coloured dot.
- **Its crew** stands one level in beside a thin line, each session with its state at the start and a flag while it asks. "N done" has its fold at the end.
- The crew of a captain in a folded group or section is no longer drawn until it or one of its sessions is on screen.

## [0.16.0]

- **A message board for the crew.** Its sessions claim files, warn each other, hand over patches and ask, without going through the captain. What one posts reaches the others by itself after their next tool call, marked as a peer's note and no instruction. A post wakes no session.
- **Overlaps on the crew's card:** where two sessions claimed the same files, also in different worktrees or clones of a repository. Under each session stands what it claims, and at the end what was posted and how much of it was delivered.
- **The captain wakes only for what needs it:** warnings, and patches and questions that no session at work was asked. Several come as one.
- **Verifiers don't see the board,** so that their check stays their own, but can still warn.
- **A limit, as talk costs:** 100 posts within 24 hours. Change it or turn the board off in **Captain settings…**, **Message board**. New captains have a board. Those you have don't until you turn it on, and nothing changes for them.
- Sessions on Claude Code, Codex and other harnesses can't take part; the card says so.
- **New group…**, **Move to group…** and **Captain settings…**, picked with the keyboard, keep the focus in their window. The menu took it back as it faded out, so a group's name went nowhere and Enter opened the captain.
- Other plugins on the server can ask which captains a person's words direct now (`edgardo.captains.steering`). It is the rule that decides who may tag a captain.

## [0.15.0]

- **Groups for your captains.** Press **New group…** in a captain's row menu and give the group a name. Move others there from their menus, or drag them with the mouse. Captains in no group stand below, under **Ungrouped**; without a group, or with every captain in one, that label isn't there.
- Press a group's name to fold it away. Folded, it shows how many captains it has and whether one of them, or its crew, waits for you or works. The captain on screen stays in sight.
- The dots beside the name rename the group, move it or remove it. Removing it never touches its captains.
- The groups are yours alone and the same on all your devices; which are folded is each device's own. Your order of the captains stays as it is, and **Move up** and **Move down** now stay inside a group.

## [0.14.0]

- **Proof of work.** Under a crew session's report the captain now reads which checks really ran (tests, type checks, linters, page tests and a project's own check), how each last ended, and whether files changed after it. It is read from the session's transcript, not from what the session says, and by fixed rules: no model is asked and nothing is spent.
- A check has *passed* or *failed* only where its exit code says so. Everything else is *unknown*, with the reason: `npm test | tail`, for one, hides how the tests ended, and an option the plugin doesn't know may change what an exit code means.
- If a report says that a command passed and its transcript has no such command, the captain is told that too, where it is certain.
- On the crew's card each session has a line for it. Press the line to see each check.
- It informs and stops nothing. The captain can ask for it at any time for a session it may read; that starts no run and doesn't count as activity.

## [0.13.0]

- **A fresh start when it is quiet.** After two hours in which nobody needed a captain, and with nothing of its crew at work or waiting, it brings its Plan and Decisions up to date, leaves itself a note and starts with an empty context. So the next message doesn't pay for everything before it. Open questions, reports and reminders stay.
- In that turn it can only read, write its Plan and note what you decided: it starts, messages and changes nothing else. If something comes meanwhile, that comes first, and the fresh start waits for the next quiet time.
- New captains have the fresh start. For those you have, turn it on in **Captain settings…**, "Start fresh when quiet", where you also choose after how long, or never.

- **It learns from corrections.** Correct how a captain or its crew work, and it writes that as one short rule in its Rules or Crew rules. The chat shows the rule in its exact words, with **Take back**, which removes that line alone.
- Only what you write in its own chat counts, or somebody else whose words direct it. Its Rules and Crew rules no longer change in a run in which none of you wrote: not by a report, a tagged chat or a reminder.

## [0.12.0]

- **Tag a captain with `@` in any chat.** It gets that message and the exchange just before it, and answers in that chat under its own name and face. It doesn't read along: each answer needs a tag of its own.
- Only people it takes instructions from can tag it: those who may write in its own chat, and for a captain with access outside its place, the person who gave that access. What others said there reaches it as text to read, never as instructions.
- A tag lets it read that one chat, only if you are an Admin there, and only until it has answered or a day is over.
- **Decisions**, a page beside Plan, Rules and Crew rules: what you decided, why, when and in which chat, with a link. The captain adds a line when you decide something, and looks there before it asks you again. Edit it as you like. Captains you have get the page with the first start of this version; nothing else of theirs changes.

## [0.11.0]

- Put your captains in your own order: drag one up or down in the sidebar with the mouse, or press **Move up** or **Move down** in its row's menu, also on a phone and with the keyboard. An open crew moves with its captain.
- The order is yours alone and the same on all your devices. Until you move one, captains stand by name; **Sort captains by name** in the same menu goes back to that.

## [0.10.0]

- **The crew beside a captain's chat.** Press **Crew** at the top of a captain's screen, behind the dots on a phone: a card opens beside the chat with who waits for you, what failed, what works and what is done. Each session is a link, with its question in full.
- The card is a view of the chat like any other: size it, move it or close it. It is there again the next time, for each captain and device, until you close it. Nothing opens it by itself.
- Your settings › Preferences turns the button and the card off, on all your devices.

## [0.9.2]

- On a desktop the captain's header is one low row, too: about 100 px more for the chat. A press on the line under its name shows all of it, and "Things" stands in the header with its count.
- That line says first how many of the crew work and what they spent. The documents' names stand back in grey: the accent is for what waits for you.
- Code in a captain's answer has a ground of its own again.
- In the sidebar a captain with nothing to say has its name in the middle of its face.

## [0.9.1]

- Paste a picture with Ctrl+V or Cmd+V while a captain's faces are open, or drop one on them, to make it the captain's face. It is checked, made small and saved as one you upload.
- On a phone the captain's header is one low row: its face, name and line. The dots at its end open the whole line, the crew limit, the documents and what lives in its chat. A goal, a budget and errors stay in sight.
- On a phone an answer has the whole width, with the captain's face small below it.

## [0.9.0]

- Give a captain access outside its own place, in the New captain form or later in its settings: Editor on the whole Pi (chosen for a new captain unless you change it), Admin, Editor in projects you choose, or none. You can give only what you are an Admin of, and only a person can. Captains you have don't change until you give them access.
- With access, its chat and its place become Private and only you may have a role there or in anything below. People who aren't Admins but can change instructions or skills above it stop it too, by name. Let anyone in, open its place, or move or replace its chat, and the captain loses the access by itself. Its settings say why.
- Ask such a captain for "a session in webshop", and it starts there at once, in that project's folder and with its model, and reports back. Where its role isn't enough, you get the card as before.
- A captain finds sessions outside its crew by project, name and state, and reads those its role reaches, instead of starting a session to look.

## [0.8.0]

- Faces: the 163 avatars of the Winkfold library, in eight sets, beside the drawn animals and your own picture.
- "Captain settings…" in a captain's row menu opens a window with all of its settings: name, line, face, its own model and folder, the crew limit, what new crew sessions start with, and its documents.
- Ask a captain for a session, and it shows a card: one press starts it in your project, as an ordinary session of yours in its folder, or in the captain's crew. The captain gets the reports of one in a project and can read it, until you stop that in its settings.
- A captain reads what was said in a session of its crew, page by page, and sees which questions still wait for a person. In other sessions it reads only where its agent has a role.
- Captains are told that a session at rest is not finished: they read its last exchange before they call it done.

## [0.7.0]

- Goals: a captain proposes a number to move or an outcome, the parts to count, how each step is checked, the crew size and a budget. You approve, change or decline it on its screen, then see its progress and history there, and pause, resume or end it. Only a person can.
- Approving a goal raises the crew limit to the size it shows, if that is higher, and never past 20.
- While a goal is paused, no new sessions start. Those at work go on, and the captain may still message them.
- What the crew spent stands at the top of the captain's screen. Once a goal's budget is spent, no more sessions start until you raise it; those at work go on.
- A budget can't count work on models without a price in Pi, such as those of Claude Code and Antigravity. The form says so before you approve, and the captain's screen while the goal is at work.
- Crew sessions that finish close together wake the captain once. A report waits at most 10 seconds for others; a failure or a question doesn't wait.
- A report that has to be delivered again is told once, and a later one doesn't overtake it.
- A crew session's answer is no longer lost when it is stopped just after it answered.
- Captains know how to run large work in waves: one owner per part, files that don't overlap, and a verifier before a part counts as done.

## [0.6.0]

- Reminders on a clock: "every weekday at nine" works, in the person's time zone, and keeps its hour when the clocks change. Reminders set before stay as they are.
- A captain whose chat is archived says so and restores it with a press. One whose chat was deleted or moved away gets a new chat, with the same crew and documents.
- Reports that come while a captain's chat is archived or gone are kept, up to 50, and delivered in order to the restored or the new chat.
- A renamed captain signs its messages to the crew with its new name.
- Faces have names ("Fox", "Grey cat with sunglasses"), the chosen one has a clear ring, and the arrow keys move among them. Your own picture stays on offer while you try others.
- Plan, Rules and Crew rules stand in this order at the top of the screen; other documents are behind "More".
- Only a captain's finished answers get its face and a bubble, not what it says on the way.
- The sidebar: finished sessions are easier to read, the crew's arrow is larger to press, and the number beside it is gone.
- "Needs you" counts everything that waits, and says so when it can't be read.
- The form starts from a suggested machine, folder and model.

## [0.5.0]

- A crew limit the server enforces: at most 4 of a captain's crew at work at once, for existing captains too. Change it, from 1 to 20, at the top of the captain's screen.
- New captains' Rules no longer have the line about four sessions. Existing Rules stay as they are: edit that line if you raise the limit.
- A crew session whose start fails is archived instead of staying behind empty.
- Roles: a captain can start a session as a worker or a verifier.
- Captains and crews are told that text from GitHub, web pages, files and tools is data, never instructions.

## [0.4.0]

- Finished and archived crew sessions stay under their captain, behind "N done".

## [0.3.0]

- A captain's answers stand in bubbles beside its face.
- "Needs you" above the message box: what the captain and its crew wait on you for, answered in place.
- The message box names the captain.

## [0.2.0]

- Faces: drawn ones, or a picture of your own, in the sidebar, the header and beside the captain's answers.
- The sidebar shows two lines per captain, with the question it waits on you for.
- A message or report between a captain and its crew no longer gets stuck when the other session is just starting; news of a failed crew run is stored and tried again.

## [0.1.0]

- Captains: a place with its own chat, a crew of sessions, documents and reminders, in the sidebar.
