# Changelog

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
