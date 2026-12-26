# Changelog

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
