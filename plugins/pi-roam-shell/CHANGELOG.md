# Changelog

## [0.1.1]

- The pills above the message box no longer cover each other. They stand one gap apart, are cut when there is little room, and go to the next line when there is none.
- **Move to background** looks like the pills beside it.
- The list of subagents is as wide as the row again when a pill of this plugin stands beside it.
- **Move to background** goes at once when the command was moved, and no longer stays for up to a minute when the server missed that a command ended.

## [0.1.0]

- Agents start commands in the background, several at once, and get a message with the end of the output when one ends by itself. The commands go on while the plugin reloads and Pi restarts.
- A line above the message box while something runs. It opens a tab with each command, its output, Stop, Restart and Run again. A machine's Settings list all that run there.
- Named shells that keep their folder and variables between commands, on the session's machine or over SSH, with an exit code for each command.
- **Move to background**, or Ctrl+B: a running `bash` command goes on without a restart, and the agent goes on too. A switch turns it off.
