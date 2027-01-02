# Machines sidebar

The coding app's sidebar as **Projects** and **Chats**, from every machine.

- **A project stands once**, though several machines have it in different folders, and folds open to its sessions from all of them. Two projects are the same when their folders have the same git remote (`origin`), else when they have the same name. When both remotes are known and differ, or a name fits several, they stay apart. So do two projects of one Pi that you gave different names. A remote is read from the files in `.git`; nothing is run, and a password in its address goes no further than the server.
- **Machines and folders…** in a project's menu says where it lives. Put one apart there if it is another project, or choose one that is the same. What you say goes before every rule, and holds for you alone.
- **Icon, colour, description…** in a project's menu makes it easy to find: one of 107 icons, an emoji or one or two letters, and
  one of ten colours, each without the other if you like. The same window takes a **description**, what the project is for.
  See [Icons and colours](#icons-and-colours).
- **A project can stand inside another**: one made there in Pi, or one that you alone show there. See
  [Projects inside projects](#projects-inside-projects).
- **Chats** are the sessions in no project, from every machine, the newest first.
- **A session's first line** has its state sign, its name, its time and ⋯. A **second, quiet line** stands under it when the session waits for your answer, has a pull request, is back from its snooze, works or failed, and says, in this order: **Needs you** (the question is in the tooltip), what it does now or why it failed (its steps and how long the run has taken are in the tooltip), its pull request, **Back**, and its machine. A row never has more than two lines, and its height doesn't change with the window or the pointer.
- **Every session's row names its machine**, this device too, by its name in Pi's list, after a small computer; one that is offline says so after a sign of its own, and its row is quieter. It stands on the second line, or on a row of one line before the time, in Projects, Chats, Snoozed, Pinned, a captain's crew and rows of another Pi (which name that Pi's machine). A name of up to about 12 characters is whole, a longer one is cut at its end; the tooltip and a screen reader have it whole. Under a machine's own heading (Group by machine) no row says it. Nothing is said where the machine isn't known: a session that works nowhere, or an archived one of this Pi, as Pi doesn't say where it worked (once restored it stands as the rest).
- **On a row of one line too narrow for all**, the time or date stays whole. From 360 px of window width the session's name gives way first, under 6rem where it must (as a few projects deep on a phone), and then the machine's name. Below that the name keeps 6rem where the row can give it and the machine gives way: its name is shown with at least 4em or not at all, and its sign stays.
- **Where the second line has too little room**, "Needs you" and the machine's name stay as long as the two fit side by side; all else gives way first, by what is there and not by fixed widths: the word of **Back**, the count of other pull requests, the number, what the session does by its ellipsis, then the sign of **Back**, the pull request's sign and dot, and the doing. A part shows whenever it fits whole, and one that goes takes its room with it. The page works this out only when a line's width, words or font change. With a name of seven characters they fit four projects deep, in English on a phone five. Past that, and for a return date that leaves no room, the machine is its sign. The tooltip and a screen reader keep what is gone. A press anywhere on either line opens the session, but on its pull request and ⋯, which are their own. Pointed at, ⋯ takes the time's place, or a return date's, and nothing else moves.
- **A project's row** is two lines beside its picture, which is as high as both: its icon and colour, emoji or letters, or without a choice a folder on a grey tile, never its first letter. On the first line stand its name and, at the end, its fold sign; folded, also the sign of what matters most inside and how many sessions it holds. Under the name one quiet line has the description you wrote, else how many chats it holds and its folder's name (a scratch project has no folder). Where it is cut, its tooltip has it whole. Projects inside projects have the same form, and stand with their sessions under a thin line, one step of `--c-indent` per level. A row is `--c-row-two` high and keeps its height under the pointer.
- **Projects and Chats fold**, each by a press on its heading. See [Folding Projects and Chats](#folding-projects-and-chats).
- A project's documents stand above its sessions, as in Pi's own tree; the layers button at the sidebar's foot hides them. All else in a project is in its Settings, in its menu.
- **"12 older"** ends each list: the sessions settled for longer, then the archived ones, of every machine. A press on an archived one restores and opens it. One of another machine's Pi is restored there, over the connection its panel uses, so that Pi must be signed in to Radius; else it says so. Of another Pi the newest 200 archived are listed, of this one the newest 1,000. Archived projects are in a line of their own at the end of Projects.
- **New**, at the top, starts everything: Projects and Chats have no "+". Its choice of a project ("Work on …") also lists the projects of your other machines, each with its machine's name ("Garden · mini"), and typing finds them. A session is made in the Pi of the machine it works on, so such a pick opens that Pi's start screen in the project, with the machine's name above it. One that is offline, or whose Pi is not signed in to Radius, is listed but can't be picked. A machine never read yet is missing until it is.
- **A chat on another machine**: New, **No project**, then the machine and a folder. **A new project** on this device: New, then **New project…** in the same list.
- **⋯** at Projects and Chats has **Machines…**, with each machine's settings, a new project there and what other plugins add.
- **An offline machine** keeps its sessions listed, marked so, as they were last read. This Pi's server keeps their names, times and folders for that, and forgets them once the machine is removed: at the next read of any machine, or its next start.
- **With [Tidy](../pi-roam-tidy/README.md)** from 0.1.2, its row "24 done" goes: the archived are in the lists here. Its rule and history are at the end of each and in the menus.
- In your Preferences, under Sidebar: **Group by machine** gives each machine a group of its own, and **All places** brings back the usual tree of places, with their documents and other things and Archive.

## Folding Projects and Chats

- **Open at first**, then as you left them, kept per person on each device.
- **Folded, a heading says how many it has**: projects, those inside others too, or chats, without the snoozed and the
  archived. A "+" after the number says that this page hasn't read all of them.
- **A sign at its right, before the count**, says what goes on inside, what matters most first: a session waits for you,
  failed, is back from its snooze, works or has a new answer. Pinned sessions, and a captain's chat and crew, aren't in
  these lists, so they don't count.
- **What is on screen stays in sight**: a chat, or a project. A session in a project stands below the project's name, without
  the project's other sessions, and also if that project itself is folded. A document's page doesn't keep its project in
  sight.
- The number and the sign come from what the sidebar has read anyway. The hidden rows aren't drawn and read nothing.
  Sessions still beyond **More** aren't in either.
- **Snoozed** has its own fold below, and so has each group under **Group by machine**, where these headings don't stand.
  **All places** and the search are as before.

## Snoozing

![The sidebar with snoozed sessions and two that are back, light and dark, and the window that snoozes one](docs/snooze.png)

**Snooze…** in a session's menu takes it out of your list for a while. **Snooze session…** in the command menu does the
same for the session on screen, and shows the start screen in its place. Choose an hour, this evening (18:00), tomorrow
morning or next Monday (9:00), a day and time of your own, or only until it needs you. The session goes on working. It is
not archived, and others who see it notice nothing.

**It comes back** when the first of these happens:

- its time has come;
- it asks you something or waits for your approval;
- it failed;
- it has an answer newer than the snooze;
- you open it, write in it or press **Bring back now**.

Back, it stands at the top of its list, marked **Back** until you open it. Point at the mark to see why it came back.

**A new answer counts as needing you**, also before the time you chose. An agent often asks in plain words, or with a form
that ends its turn, and for Pi both are answers like any other. So a session at work comes back when its work is done.

**Snoozed**, a folded group at the end of the lists, has them all, each saying where the time stands when it returns:
more than a week away, by its date alone, with the hour in the tooltip. **Bring back now** is in the row's ⋯ menu, so
that no single press on a row brings a session back. Back, a session stands at the top of its list with **Back** on its
row's second line. Search finds them, and with **All places** they stay in Pi's own tree. A project whose sessions are
all snoozed says how many.

- **What waits for you stays.** A session that asks something or failed can't be snoozed; the window says why.
- **Pinned** sessions, and a captain's chat and crew, stay where they are and have no **Snooze…**.
- **Kept on the server** as your own marks, the same on each of your devices. No timer has to run: each page works out from
  the marks and the session's state whether it is snoozed. A restart, or a time that passed while Pi was off, loses nothing.
- **In doubt it shows.** If your open questions can't be read, or a snooze can't, the session is in the list. Without this
  plugin all of them are.
- A chosen time is a moment: in another time zone it is the same moment, at another hour. If a device's clock is wrong, so is
  the time a session returns there. One set back by more than an hour brings the session back at once.
- **Not for sessions of another machine's Pi.** This Pi learns only that they work or failed, not that they ask something,
  and reads even that only now and then. Snooze them in that Pi.
- **With [Tidy](../pi-roam-tidy/README.md)** from 0.1.3, its automatic rule leaves a snoozed session, and one that is back
  until you open it. An older Tidy doesn't know of snoozes and may archive one meanwhile; **Keep: never archive** in its
  menu prevents that.

The idea is from [Superego](https://github.com/githubnext/superego) by GitHub Next (MIT). No code was taken from it.

## Projects inside projects

![The sidebar with projects inside a project, light and dark, and the window that makes a new one](docs/inside.png)

There are two ways, and a project's menu says which one it is:

| | A sub-project in Pi | Shown inside |
| --- | --- | --- |
| Made by | **New sub-project…** | **Show inside a project…** |
| What it is | A project whose place is in another. It has the settings and people from above, and is archived and deleted with it. | Your list alone. Its place, folder, settings, people and sessions stay as they are. |
| Who sees it | Everyone with access | You, on each of your devices |
| Undone by | Pi's **Move…**, for everyone | **Stop showing inside** |
| The menu has | **A sub-project in Pi…**, which says of what | **Stop showing inside** |

- **New sub-project…** asks for the machine first, then Pi's own form for the folder there. Where that machine's Pi has the
  project, the new one is made in it. Where it hasn't, it becomes a project of its own there, shown inside for you; the
  window says so beforehand. This plugin never moves a project in Pi.
- **A project on several machines stands once**, with its icon, and goes inside as one. Where it is a sub-project on one
  machine and at the top on another, it stands inside: a place in Pi goes before what you say. Put them apart in
  **Machines and folders…** if they are two.
- **Order**: sub-projects first, by name, then the project's documents and sessions. They are few and stay where they are,
  while sessions change place with every answer.
- **Three levels** are offered: a project, one inside, and one inside that. Below that the sidebar has no room for a name.
  What Pi has deeper is shown.
- **None gets lost.** While the project it is shown inside is archived, deleted, never read or beyond "More", a project
  stands at the top, and goes back once that one is there again. Of a circle, the last step is left out.
- **New** says after each project's name what it is inside. Typing the outer project's name finds the sub-projects in Pi and
  all those of other machines, but not this Pi's that you only show inside: Pi's own search picks those.
- **Grouped by machine**, a project stands inside the nearest one that this machine's list has. **All places** is Pi's own
  tree, so it has the sub-projects in Pi alone.
- Sub-projects often share a name, such as "web". Two in different projects are two projects here, whatever their names.
- An older version of this plugin shows all of them in one list and keeps what you chose for when you update again.

## Icons and colours

![The sidebar with projects that have icons and colours, light and dark, and the window that sets them](docs/looks.png)

- A choice is kept and shown at once, for you alone, on each of your devices. **Reset** brings the folder back and leaves the description.
- **The description** (up to 200 characters) stands under the project's name. It is kept beside the looks, under a key of
  its own (`edgardo.machines.descriptions`), so a version before 0.10.0 reads the looks as before. A project on several
  machines shows the first one its projects have.
- **A project on several machines has one look.** When you join two that each have one, the row shows the look of the
  project it takes its name from, this Pi's own first. The other keeps its look and has it again once put apart. One that
  had none keeps the row's when it is put apart.
- **A project with an icon or a colour stands on a tile** of `--c-tile` in that colour, two tones of it with the picture
  in white, the same in every theme. Without a colour the tile is grey. A colour without an icon gives a folder on the
  tile. A project with neither has the folder on the grey tile in its row of two lines, and the plain folder elsewhere.
- **It shows** on the project's row here, grouped by machine, under All places and at the head of its menu on a phone; in
  New's choice of a project, but for the project already chosen, which has its check mark; and in the title bar while the
  sidebar is out of view.
- **It can't show** where Pi asks for the icon of a kind and not of a project: in "Work on …" itself, in ⌘K's search, in
  mentions, in Settings and on Home. The collapsed sidebar and Pinned have no icons of projects. In Pi on another machine
  you have the looks you chose there.
- An icon that this version doesn't know, from a newer one, is a folder here and is kept.

## Group by machine

- A project shows under every machine its sessions run on; one with no sessions shows under its default machine.
- A session moved to another machine moves to that machine's group.
- A captain's chat and its crew are left out while the sidebar has the Captains plugin's section; without it they show here.
- Sessions whose machine is gone or can't be read show under "No machine".
- Under each other machine, the sessions and projects of the Pi running on that machine (owner only, signed in to Radius): this Pi reaches the machine over its connection, reads that Pi's default store, and lists its projects (even empty ones) and sessions. A session opens beside the sidebar, in the same window, as the app's own session screen: its transcript, tabs, files, terminals, changes, model, requests and composer, all of that machine's Pi. A project opens the app's own start screen there. Escape closes the panel. A machine whose Pi is not signed in to Radius still lists its sessions and projects, but they can't be opened from here.
- A **+** on a machine offers **New session** and **New project…**; on a project it starts a session in it. On another machine both are made in that machine's own Pi: the session from the app's start screen, the project by the app's own form, then opened. On This device a new session first opens a window to pick where it works (the app's own location page; with the commands plugin off, the start screen). A new project's folder picked on another machine moves the form to that machine's Pi. A session is always made in the Pi of the machine it works on: choosing another machine's folder anywhere a new session's location is chosen (the start screen, a project's Change folder, the "+" window) opens that machine's start screen in that folder. So a machine whose Pi is not signed in to Radius can't be given new sessions from here.
- A machine's dot is filled while it can be reached. While folded, a sign says a session of this Pi on it waits for you, failed, is back from a snooze, works or has a new answer.
- In every part of the sidebar, a session's row says what goes on there in the same way: its state sign at its start, and on its second line a flag with **Needs you** when it waits for your answer, what its agent does or why it failed, and its pull request with the Pull requests plugin (`edgardo.pulls`). An idle session with none of these has no second line. In the list that Quiet look's Activity opens, a row is one line, with these at its end.
- A session shows once: a pinned one stands only in Pinned, and grouped by machine Quiet look's Activity neither shows nor reads anything while the groups show or load. A folded project has a sign at its row's end when a session in it waits for you, failed, is back from a snooze, works or has a new answer.
- A session of another machine's Pi shows whether it works or failed, read every 20 seconds while one works. Its folded project has a sign for it.
- A long list shows its six newest sessions, those that need a look and the one on screen; "N older" shows the rest.
- Folds are kept per person on each device.

How another Pi is reached: this Pi's server signs the owner in at that Pi through Radius and relays the page to it (`remote-relay.ts`): that Pi's page protocol, and the addresses it answers for files and terminals. The page draws the app's own components over that connection (`remote-host.tsx`), with this Pi's code and plugins, so the two Pis should run the same version. Pi's API has no public way to place its components over another connection: the plugin finds the page's React context itself, which a Pi update may break; the panel then says it can't show the session. A link inside a remote session to a place the sidebar doesn't list opens only in that machine's own Pi.

If the machine list can't load, the usual tree stays visible.

## For other plugins

A plugin adds items to the menus of Projects and Chats, and below their older sessions, through the page registry
`edgardo.machines.section-actions` (version 1; `section-actions.ts`). `edgardo.machines.has-archived` (`covers.ts`) says
whether the lists here have the archived sessions, so that a plugin with a list of its own can leave it out.

A plugin adds items to a machine, in its "+" and in **Machines…**, through the page registry `edgardo.machines.machine-actions` (version 1;
`machine-actions.ts`): each has an `id`, a `title`, an `order`, maybe an `icon`, and a `run` that gets the machine and the
sessions of this Pi shown under it. This repository's Tidy uses it.

On the app's start screen this plugin takes Pi's `LocationCommand`, the one component told where a new session will work. It
hands the same on to the component `edgardo.machines.start-location` (`new-elsewhere.tsx`), which takes
`LocationCommandProps`. Another plugin gives it with `componentOf`; `onChange` with a place on another machine opens that
machine's Pi. This repository's Sandboxes uses it.

A phone app's server asks for a person's project looks through the remote contract `edgardo.machines.project-looks`,
version 1 (`project-looks.ts`). Only a signed-in person is let in on it, and no id of a person is passed: server code
holds it from an object that serves that person, with `ctx.get` in a method or `self.get` in its factory, and gets that
person's looks and nobody else's. Declare it by name and version, with the same members.

```ts
params: {}, hostAddress: () => Server(), admission: obj({ person: PersonId }),
state: { looks: arr(obj({ project: str(), icon: str(), color: str(), description: str(), shape: str(), box: str() })) }
```

`looks` is all the person keeps, live, a project with a description alone too. `project` is the project's id on its own
Pi. `icon` is `icon:<name>`, `emoji:<one>`, `letters:<up to two>` or `""`, which is a folder, as is a project that isn't
listed. `color` is `red`, `orange`, `yellow`, `olive`, `green`, `teal`, `blue`, `indigo`, `purple`, `pink` or `""`.
With `icon:<name>`, `shape` is its outline as an SVG path and `box` that path's view box; else both are `""`. A row that
joins several projects takes icon and colour from the first of its ids that has either, and the description from the
first that has one.

The tile as the sidebar paints it: corners of 28.5 %, a gradient from `oklch(0.66 C H)` at the top to
`oklch(0.52 C H)`, C 0.13 with a colour and 0 without, H red 18, orange 48, yellow 85, olive 118, green 152, teal 195,
blue 240, indigo 275, purple 310, pink 350; the picture white, 68 % of the tile.

## With Quiet look

Quiet look's Activity, a row of counts under Search, shows beside **Projects** and **Chats**: what needs you, what
failed, what works and what is new. **It counts the sessions of this Pi alone**, not those of another machine's Pi, which
the lists here have too.

With **Group by machine** the groups say the same, and this plugin tells Activity so: it contributes to Quiet look's
registry on the page, `edgardo.look.activity-covered` (a boolean, version 1; `covers.ts`): `true` from its start, until
what you chose is known and while the groups load, and `false` with Projects and Chats or where the groups can't show.
While it is `true`, Quiet look's Activity (from its version 0.4.0) shows and reads nothing. The contribution leaves with
this plugin, and nothing reads it without Quiet look. For an older Quiet look a rule in `machines.module.css` hides
Activity while grouped.

## Development

40 of the icons are Pi's own, from its public API. The other 67 are of the same family, Google's Material Symbols Outlined
(Apache License 2.0, `licenses/material-symbols.txt`), as Elanor packages them: `icon-paths.ts`, made by
`node scripts/icon-paths.ts`, which lists their names. The same script makes `icon-shapes.ts`, every icon's outline for
`project-looks.ts`. A name in `icon-words.ts` and a line in `icons.tsx` add one more.
`LOOKS=1 npm run shots -- [folder]` takes the pictures and prints each colour's contrast; `FOLDS=1` takes those of folded
headings, and `ROWS=1` those of every state a row has.

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (the page test needs Node 26).
