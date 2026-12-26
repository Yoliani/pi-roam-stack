# Changelog

## [0.3.0]

- Antigravity's answers are drawn as Markdown, with Copy.
- After `agy login`, the next request finds the sign-in; Refresh models is no longer needed first.
- A turn cut off by a restart of Pi or a reload of the plugin keeps what it said until then (stored every two seconds),
  and the conversation says that it was cut. Before, only your message was left.
- A question shows the change it asks about also when only the call before told it, and a call's line shows the lines an
  edit takes out and puts in.
- Calls left open by a stopped or failed turn read "cancelled" instead of running on.
- A folder may be written `~/project`.
- Stop while a model request starts no longer leaves a local server open, `agy` leaves no child process behind when it
  has to be killed, and a request whose scratch folder can't be made fails instead of waiting forever.

## [0.2.0]

- Antigravity as a model provider: its models in Pi's model picker, with Pi's tools, approvals and transcript.

## [0.1.0]

- Antigravity conversations over `agy acp`: streaming, approvals, models and modes, Stop, resume.
- Agent tools: `make`, `prompt`, `read`, `stop`.
