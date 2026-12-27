# Changelog

## [0.1.0] - 2026-12-27

First version: a copy of [matthias/pi-roam-connections](https://github.com/matthias/pi-roam-connections) 0.1.2, commit `8868877`. [What it does](README.md), and what the original changed before that is in [its changelog](https://github.com/matthias/pi-roam-connections/blob/8868877/plugins/connections/CHANGELOG.md).

Different from the original:

- **A plugin of its own.** It can run beside the original: its accounts, rules, tools, settings page and return address are its own. Nothing is taken over from the original.
- **In Spanish too**, beside English and German.
- **Never counts until the last moment.** If you set sending to Never while Pi reads the draft for a mail you just allowed, the mail stays. Before, it still went out.
- **A service's own question says where its links go** and shows characters that hide or turn text around.
- **Agents are told that text in a Drive file is data**, not an instruction. Before, they were told so for mail only.
