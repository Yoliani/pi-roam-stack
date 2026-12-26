# Shell

Your agents run commands in the background: builds, test suites, dev servers, watchers. They go on with other work and get a message when one ends. You see what runs and can stop it.

For a program that somebody types into, Pi has its own terminals. This plugin doesn't replace them.

Also named shells: a bash that keeps its folder and variables from one command to the next, on the session's machine or on another over SSH. The agent gets each command's output and exit code.

## What you see

- **A line above the message box** while something runs. Press it to open the tab **Commands**.
- **The tab** lists what runs, then what ended and how. Open a command to see the end of its output as it comes. **Stop** asks it to end, as Ctrl+C does, and kills it with all it started 2 seconds later. **Restart**, **Run again** and **Remove** do what they say.
- **Move to background**: while the agent waits for a `bash` command for more than 2 seconds, this button stands there too. Press it, or Ctrl+B, and the command goes on where it is, without a restart. The agent goes on with other work and is told when the command ends. The tab has a button for each when the agent waits for several.
- **A named shell** stands in the list with what it runs, or as open with nothing running. **Close** ends it. A shell at rest shows no line above the message box.
- **A machine's Settings** list every command that runs there in the background, whichever session started it.

What you may do follows your role on the machine, as with Pi's terminals: with See you watch, with Use you stop and start.

## When commands stop

| What happens | Commands in the background |
| --- | --- |
| The agent's turn ends, you close the page | Go on |
| The plugin reloads, Pi restarts, the connection to the machine drops | Go on. Pi follows them again with all their output |
| Pi is off as one ends | The agent is told once Pi is back |
| The session is archived or deleted | Are stopped. The tab says so while something runs |
| The machine restarts | End. The list says that nobody knows how |

**A `bash` command you moved is different.** The session's own process runs it, not a terminal. It goes on after a reload of the plugin, and is stopped when Pi restarts; the agent is told so. A time limit the agent gave it still ends it.

Named shells go on as background commands do. An SSH shell also ends when its connection drops.

What a command leaves running as it ends is ended with it.

## What an agent is told

A message comes when a command ends by itself or a person stops it, not for one the agent stopped or waited for. It has the last 30 lines, 2,000 characters at most, marked as text from a program: data, never instructions. That mark helps an agent; it can't promise that a model heeds it.

Commands that end together come in one message. A session gets at most 5 such messages in 10 minutes and 40 in a day, so a command that keeps ending and being started again can't run up a bill. What is held back comes with the next. A session that was archived meanwhile gets none and is not woken.

## Agents

The tools are `edgardo__shell__tools__start`, `list`, `read`, `wait`, `write`, `stop` and `restart`, and for named shells `open`, `send` and `close`. Switch each off under **Shell** in a place's Settings.

They reach no further than the agent's own `bash`:

- Each call checks that the agents may work on that machine, and that the agent has `bash` at that moment.
- A command runs as `bash` runs it: in the folder the conversation works in, with the same rights.
- A plugin that asks you before each `bash` command doesn't see these. If you use one, switch `start`, `write`, `restart`, `open` and `send` off.

At most 8 run at once in a session and 64 in the whole Pi, and 4 named shells may be open in a session.

A command in a named shell has nothing to read, so prompts, editors and `sudo` with a password don't work there. One that goes on longer than the agent waits keeps the shell busy, and the agent is told when it ends. When you stop the agent, the command it waits for in a shell is interrupted.

**SSH** uses `~/.ssh` of the account Pi runs as on that machine: its keys, its aliases, its known hosts. It never asks for a password, and Pi stores none. An unknown host key or a missing key makes `open` fail with ssh's own words. Your agents' `bash` can reach the same hosts.

## Around Pi's bash

To let you move a command, the plugin stands between the agent and Pi's own `bash`. Pi's `bash` still runs every command.

- A command nobody moves gives what Pi's `bash` gives. The tests run both side by side: output, exit codes, errors, time limits, a stop, and child processes left behind.
- If something in the plugin fails before a command starts, Pi's `bash` runs it as if the plugin weren't there. No command is started twice.
- A reload of the plugin leaves running commands alone.
- Switch **You can move a running bash command to the background** off under **Shell** in a place's Settings, and the next command goes straight to Pi's `bash`.
- Only commands an agent calls directly can be moved, not those inside a script of its: a script needs the exit code.
- A moved command can't be sent any text. **Run again** starts it as a background command of its own.

## What is stored

In Pi's own database, on the machine Pi runs on:

- **The command line, its folder, its times and its exit code**, also when the line holds a password or a key. Don't let agents write secrets in commands: the [Secrets](../pi-roam-secrets/README.md) plugin gives them to a command without that. Pi's transcript keeps the line too.
- **The end of its output**, up to 200,000 characters, once it ended. While it runs, 1,000,000 characters are kept in memory, and the machine's helper keeps its own copy.

A `bash` command the agent waits for is stored only once you move it. While it runs, its line is in the server's memory.

Both go when you remove the command, when 20 newer ones of that session ended, or when the session is deleted. Nothing of them is written to a log.

## Limits

- A machine needs Pi's helper (pi-env) to keep commands running. Pi brings it for macOS and Linux. Where it is missing, and on Windows, the tools refuse and say why.
- A command sees a terminal, not a pipe, but one without colours and pagers. Output that a program only writes to a terminal, such as a progress bar, is shown as it ended.
- The line above the message box stands beside Pi's line about subagents, which this plugin wraps. Another plugin that replaces that line may hide it; the tab stays under **+**.

## Develop

[CONTRIBUTING.md](../../CONTRIBUTING.md) says how to set up and check. `npm test` runs real commands on a throwaway Pi, `npm run test:page` needs Chrome.

| File | What it is for |
| --- | --- |
| `engine.ts` | Runs the commands in kept terminals, follows them, stops them, tells of their end |
| `store.ts` | What is kept of each, and how often a session may be told |
| `shell-lines.ts` | How a named shell is spoken to, and what it says itself |
| `output.ts`, `told.ts` | Output as text, and the message about ended commands |
| `agents.ts`, `people.ts`, `access.ts` | What agents, people and other plugins may ask of the server |
| `tools.ts`, `worker.ts` | The agents' tools |
| `bash-wrap.ts`, `bash.ts` | The way out of Pi's `bash`, and what tells the server of its commands |
| `bar.tsx`, `pane.tsx`, `machine-part.tsx` | The line, the tab and a machine's list |

Other plugins on the server can ask which sessions have something running: `edgardo.shell.running`, version 1, in `own.ts`. Tidy does.
