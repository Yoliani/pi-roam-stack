# Changelog

## [0.11.0]

- A pull request's number shows wherever it fits, and a part of a second line that goes leaves no hole.
- **Every session says which machine it runs on**, this device too, with a small computer before its name: in Projects,
  Chats, Snoozed, Pinned, a captain's crew and rows of another Pi. Before, only sessions elsewhere did, and the name was
  the first thing to go where a row was narrow.
- **A narrow row keeps the machine.** On its second line the machine's name stays as long as it fits beside "Needs you":
  all else there gives way first. From 360 px of window width, a row of one line shortens the session's name before the
  machine's.
- Grouped by machine, rows under a machine's heading say nothing, as before; Pinned, Snoozed, a captain's crew and All
  places, which stand under none, now say it.

## [0.10.0]

- **A project stands in two lines** beside a picture as high as both: its name, with the signs it had at the end, and
  under it one quiet line. Without an icon or colour it has a folder on a grey tile.
- **Give a project a description** in its **Icon, colour, description…** window, called **Icon and colour…** before. Without one the line says how many chats it holds
  and its folder's name. Looks are kept as before; descriptions have a key of their own.
- The count at a folded project's end has the sessions of other machines too.
- Other plugins' server code, such as a phone app's, can ask for a person's project icons, colours and descriptions
  (`edgardo.machines.project-looks`), as that person.

## [0.9.0]

- **The sidebar in the shape of design C.** A session's first line has its state sign, its name, its time and ⋯. A
  second, quiet line stands under it when the session needs you, has a pull request, is back from its snooze, works or
  failed. It says so in this order: **Needs you** (the question is in the tooltip), what it does or why it failed, the
  pull request, **Back**, and the machine when that isn't this device. A row with no second line says its machine on the
  first one.
- **A project's row** shows its name and its fold sign; folded, also the sign of what matters most inside and how many
  sessions it holds. One with an icon or a colour stands on a tile of that colour with its picture in white. Projects inside projects and their
  sessions stand under a thin line, one step of 20 px per level.
- **Nothing leaves a row or lies over anything else**, on a phone or a desktop, and a row's height doesn't change with
  the window or the pointer. Where the second line has too little room, the machine goes first, then the word of
  **Back**, then the count of other pull requests, then what it does is cut by an ellipsis. **Needs you** stays whole, so
  in the deepest rows of a narrow list the other signs go too. The tooltip and a screen reader keep what is gone.
- **A press anywhere on a row opens it**, on either line, with the mouse or a finger and with the usual modifier keys. A
  pull request is still its own link.
- Pointing straight at a row's second line shows ⋯ as pointing at its first does, and a press on the second line of
  another Pi's session opens it.
- A row of a machine out of reach steps back by its name's colour, not by fading, so its words read at 4.5:1.
- Pointed at, ⋯ takes the time's place.
- **Snoozed** has its fold sign in sight, as Projects and Chats have theirs. A return more than a week away shows its
  date alone, the hour in the tooltip.
- **Snoozed** rows say where the time stands when each one comes back. **Bring back now** is in the row's menu alone, no
  longer a button on the row. Opening a snoozed session still ends its snooze. A session back from its snooze says **Back** on its second line.
- The words **Working**, **Waiting**, **Failed** and **New answer** under a name give way to the state signs, and an
  answer's text or a question no longer takes a line of its own.
- **Quiet look's Activity shows again** beside Projects and Chats; it counts this Pi's sessions. Grouped by machine it
  stays hidden, as before.
- **Projects**, **Chats** and **Snoozed** fold as before, and folded they keep their count and their sign.
- **Group by machine** and **All places** keep working and keep their look.
- **How long a run has taken** stands in the tooltip of the working line, with its steps, and is worked out when you
  point at it: a working row no longer runs a timer.

## [0.8.0]

- **Projects and Chats fold.** A press on the heading hides everything under it, another shows it again, each on its own.
  Both are open at first, and each of your devices remembers how you left them.
- A folded heading says how many it has, and a dot beside its name says when something in it waits for you, failed, is back
  from a snooze, works or has a new answer. Its menu stays.
- The chat on screen stays in sight below its folded heading, one in a project with the project's name above it.

## [0.7.1]

- Works together with the Sandboxes plugin, whichever of the two you install first: its menu on New lists your other
  machines, and choosing one opens that machine's Pi, as it does everywhere else here. You notice nothing without that plugin.

## [0.7.0]

- **Snooze a session.** **Snooze…** in a session's menu, or **Snooze session…** in the command menu, takes it out of your
  list: for an hour, until this evening, tomorrow morning or next Monday, until a day and time of your own, or only until
  it needs you. It goes on working, and nothing changes for others who see it.
- It comes back at its time, or at once when it asks something, waits for an approval, fails or has a new answer. It then
  stands at the top of its list, marked **Back** until you open it. Opening or writing in a snoozed session ends the snooze.
- **Snoozed**, a folded group at the end of the lists, counts them and says when each returns, with **Bring back now**.
  Search finds them too.
- Snoozed sessions are the same on each of your devices.
- A session that asks something is marked as waiting also when more than 50 questions are open. Before, only the first 50
  were read.

## [0.6.0]

- **Projects inside projects.** A project's sub-projects stand inside it, above its sessions, and fold with it. The dot of
  a folded project tells of all that is in it.
- **New sub-project…** in a project's menu makes one: choose the machine, then the folder. Where that machine's Pi has the
  project, it is made inside it. Where it hasn't, it is a project of its own that only you see inside.
- **Show inside a project…** puts a project you have inside another, across machines too, and **Stop showing inside** takes
  it out. Only your list changes; nothing moves in Pi. Kept for each person, the same on each of their devices.
- New's choice of a project says what each is inside, and so do the choices in **Machines and folders…**.
- Grouped by machine, sub-projects stand inside their project as well.
- Two projects of one name that are in different projects are no longer taken for one.

## [0.5.0]

- **Icon and colour…** in a project's menu gives the project an icon, a colour, or both. There are 107 icons with a
  search, and an emoji or one or two letters do as well. Ten colours, each as easy to read as the sidebar's other icons in
  every theme. **Reset** brings the folder back.
- A project on several machines has one look for all of them. Kept for each person, the same on each of their devices.
- It shows in the sidebar, folded and open, grouped by machine and under All places, in New's choice of a project, and
  before a session's title while the sidebar is out of view.
- On a phone such a project keeps its icon, with its fold small before it.
- A project of another machine's Pi has a menu on its **⋯** with both windows, also when grouped by machine.
- Grouped by machine, **Machines and folders…** says where a project lives. Before, it found none after a reload.

## [0.4.1]

- **New starts everything.** The **+** at Projects, at Chats and on each project is gone, and so is "New chat on …" in the
  menu of Chats. Group by machine keeps its own.
- New's choice of a project also lists the projects of your other machines, with the machine's name. Typing finds them. A
  pick opens that machine's start screen in the project. One that can't be reached now is listed, but can't be picked.
- The start screen of another machine says which machine it is.
- Every session says which machine it runs on, those on this device too. Before, only those elsewhere did. An archived
  session of this Pi has no label, as Pi doesn't say where it worked.

## [0.4.0]

- **Projects and Chats** in place of one group for each machine. A project of several machines is one row and folds open
  to its sessions from all of them. Every session in no project is a chat, from any machine, the newest first.
- A session on another machine than this device says which, in a small label under its name.
- The same project is told by its git remote, else by its name. **Machines and folders…** in its menu says where it lives,
  puts one apart that is another project, and joins two that are the same. Kept for each person.
- **All places** is gone. A switch in your Preferences, under Sidebar, brings it back.
- **Group by machine**, there too, keeps the sidebar as it was.
- **"12 older"** at the end of each list holds the sessions settled for longer and the archived ones, of every machine. A
  press on an archived one restores and opens it, in the Pi it is of. One that can't be restored from here says so.
- **+** on a project of several places asks for the machine and folder, the last used first. With one place, and for a
  chat, the session starts at once. **⋯** at Chats starts one on another machine.
- **Machines…** in the menus of Projects and Chats has each machine's settings, a new project there, and what other
  plugins add to a machine.
- A project's documents stand above its sessions. Pi's layers button at the sidebar's foot hides them.
- An offline machine's sessions stay listed, marked so, also after a reload. The server keeps their names, times and
  folders for that, until the machine is removed.
- A machine that can't be read says so in a line below, and holds nothing else up.
- Hundreds of sessions cost little: only the rows you see are drawn.

## [0.3.2]

- Other plugins can add items to a machine's "+". With the Tidy plugin it offers **Archive finished sessions…** for what
  shows under that machine.

## [0.3.1]

- Folding All places hides Archive again: in Pi Roam 1.12 it stayed below the machines.

## [0.3.0]

- Pictures and files of another machine's Pi larger than about 64 KB open; they broke off before.
- A download from another machine's Pi stops there too when you leave it.
- A page open for more than a day keeps opening another Pi's files and terminals.
- A machine whose Pi takes the connection but never answers is given up after 30 seconds and tried again. A sign-in
  that no longer reaches its Pi is made anew.
- A question you answered no longer stays as "Waiting" when your Inbox could not be read.
- Another machine's Pi is read once at a time, not once for each part of the page that shows it.
- A folded project of another machine's Pi has a dot when a session in it works or failed.

## [0.2.0]

- Quiet look's Activity is told when the machines show: from its 0.4.0 on it reads nothing meanwhile, and no longer shows
  for a moment while they load.
- A captain's chat and crew show only under Captains, with the Captains plugin.
- A line under each session with its progress: what its agent does and for how long, its open question, its failure or
  a new answer.
- A label with an icon for its status: Working, Waiting, Failed or New answer. A folded project shows a dot for it.
- A session shows once: one you pinned only in Pinned, and Quiet look's Activity gives way to the labels.
- Each session's pull request in that line, with the Pull requests plugin.
- Other machines' sessions show when they work or failed.

## [0.1.0]

- Projects and sessions grouped by machine, with "All places" to show the usual tree.
- A "+" on each machine and each project: here it opens the location window, makes the session and opens it; on another
  machine it starts a session of that machine's own Pi.
- Other machines' Pis: their projects and sessions listed under their machine (signed in through Radius).
- Another Pi's project is a folder that folds, its sessions inside it. A machine that can't be read says why, and the
  list is read again on coming back to the page.
- Another Pi's sessions and projects open beside the sidebar as the app's own session and start screens, over a relay
  to that Pi: transcript, tabs, files, terminals, changes, model, usage and requests. Escape closes them.
- A new session is always made in the Pi of the machine it works on, also when another machine's folder is chosen on the
  start screen. A "+" on a project makes its session in that project.
- A machine's "+" also makes a new project there.
- Sessions in a project use the sidebar's whole width, their times in one column. "+" shows on hover on a desktop.
- Each machine is a group's head, with a dot saying whether it can be reached, not a level: names gain an indent of
  width. This device comes first. A folded machine shows whether a session in it failed, works or has a new answer.
- A place shows its six newest sessions, those that need a look and the one on screen; "N older" shows the rest.
- Placeholder rows while another machine's Pi is read, and a centred note where its screen can't show.
