# Rules of this repository

The source of our Pi Roam plugins, one folder each in `plugins/`. Setup and commands: [CONTRIBUTING.md](CONTRIBUTING.md).

- **Read the plugin's README first**, and its own `AGENTS.md` if it has one. The README says what the plugin does, its limits and often what each file is for.
- **Each plugin stands alone:** its own dependencies, version, changelog and tests. Run commands in its folder. Never import from another plugin's folder.
- **Never install anything at the root.** Its `package.json` only tells Pi Roam where the plugins are.
- **Use Node 26.15.1 or newer.** With an older one `npm run check` fails at its last step.
- **Before you call a change done**, run `npm run check` and, where the plugin has them, `npm test` and `npm run test:page`. Say what you didn't run.
- **A change people notice** goes in the plugin's `CHANGELOG.md` and, where needed, its README.
- **Never rename** a plugin (`name` in `plugin.json`), a kind, a table or a tool: stored data and other plugins use those names.
- **When what is stored changes**, add a version with its migration and a test that opens the old data.
- **Interface texts** go in `messages.ts`. What agents read stays in English.
- **Use only `@earendil-works/pi-roam/v1…`**, Pi Roam's public API. Read its docs instead of guessing.
- **A running Pi may load these folders directly.** A broken file here can break it at its next apply. Don't apply, restart, install or remove plugins unless asked.
- **The repository is public:** no keys, addresses, emails or real machine names, also not in tests and pictures.
- **Two plugins stay local:** `plugins/pi-roam-look` (it carries Superlogical's palettes) and `plugins/pi-roam-ask`. Never commit or push them until their owner says so.
