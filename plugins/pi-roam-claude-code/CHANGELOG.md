# Changelog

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
