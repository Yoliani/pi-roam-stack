# Changelog

## [0.3.1]

- On a phone the row under the message box takes one line where it fits, else two tidy ones: a long model name is cut
  short instead of taking a line of its own, and the figures run from edge to edge.
- Why a pick was refused stands on a line of its own on a phone.

## [0.3.0]

- A turn cut off by a restart of Pi or a reload of the plugin keeps what it said until then (stored every two seconds),
  and the conversation says that it was cut. Before, only your message was left.
- A question shows the change it asks about also when the harness told it only with the call before, as Codex does for
  file edits. Before, such a question offered Allow with nothing to read.
- An edit's line shows the lines taken out and put in where the harness gives a diff, not only the file's name.
- Calls left open by a stopped or failed turn read "Stopped" instead of running on.
- A folder may be written `~/project`, also on another machine.
- A harness started through a wrapper such as `npx` leaves no process behind when it doesn't end by itself.
- Screen readers are told when the harness waits for an answer.

## [0.2.0]

- The conversation looks as Pi's own transcript does: its lines in the conversation's column, the field in the dock
  below, answers as Markdown with Copy, messages in the transcript's bubbles, thoughts and tool calls as lines that
  open their whole, a question as a card.
- Every harness's tool calls are written alike: what a call does (`read`, `edit`, `execute`…, from ACP's kind), its
  state in our words (`running`, `done`, `error`) and what it was asked. Version 2's stored calls read as they are.

## [0.1.0]

- Harness conversations over the Agent Client Protocol with Claude Code, Codex, OpenCode and Antigravity: streaming,
  approvals, models and modes, Stop, resume (or load).
- Agent tools: `make`, `prompt`, `read`, `stop`.
- The composer footer: the harness's logo, model, effort and mode.
- A harness button in a session's own composer.
- Conversations on other machines Pi reaches, in the folder the chat works in.
