# Changelog

## [0.2.0]

### Added

- When your Claude plan's limit is used up, the error says so and when it resets, and Pi doesn't retry it.
- After `claude auth login`, the next request finds the login; Refresh models is no longer needed first.

### Fixed

- A session's worker takes a model's route and thinking from the account's catalog, not only from the shipped list: a
  `[1m]` model is asked for with its 1M context, and a model without adaptive thinking (Haiku 4.5) isn't sent it.
- A model offered both with and without 1M context is listed as two, not twice under one id.
- One failed look at the login (a timeout, a broken answer) no longer signs the provider out and empties its models.
- A Claude Code that can't be started while the models are read no longer raises an error nobody catches in Pi's server.
- A session's worker that ends, and a reload of the plugin, end their Claude Code processes and remove their
  `pi-claude-code-…` folders (the system prompt and tools) at once. Folders left by killed workers go after a day.

## [0.1.1]

### Fixed

- Model definitions now take their context window and output-token limit from Pi's built-in Anthropic catalog (by model
  id) instead of the `"1M context"` wording in Claude Code's description, which current Claude Code no longer sends, so
  every model showed 200K context. A `[1m]` route is always 1M; models Pi doesn't list yet fall back on the row's
  adaptive-thinking flag (newer families: 1M / 128K out, older: 200K / 64K out).
- Updated the fallback catalog to Claude Code's current models (Opus 5.6, Sonnet 5.6, Fable 5.2, Haiku 5.5).

## [0.1.0]

### Added

- First version: the `Claude Code` model provider (`edgardo.claudecode.provider`), made in Pi at the plugin's start;
  its catalog from `claude auth status` and Claude Code's model probe; its model definitions for sessions' workers; and
  the worker's request code streaming through `claude -p` (ported from earendil-works/pi-claude-code).
