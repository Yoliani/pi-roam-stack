# pi-roam-stack

My plugins for [Pi Roam](https://pi.dev/roam): captains that direct other agents, other coding agents and their models, pull requests, plan limits and the sidebar.

## Plugins

They need Pi Roam 1.10.0 or newer.

| Plugin | What it does | Inspired by |
| --- | --- | --- |
| [Captains](plugins/pi-roam-captains/README.md) | Long-lived agents that direct a crew of sessions, with documents and reminders | [@IgorWarzocha](https://github.com/IgorWarzocha), [@githubnext](https://github.com/githubnext), [@AdityaKodez](https://github.com/AdityaKodez), [Capy](https://docs.capy.ai/captains) |
| [Automations](plugins/pi-roam-automations/README.md) | Tasks that run by themselves, once, every so often or on a clock, in a session you have or a new one each time; and reminders for you | [@badlogic](https://github.com/badlogic), [@githubnext](https://github.com/githubnext) |
| [Agent harnesses](plugins/pi-roam-harnesses/README.md) | Claude Code, Codex, OpenCode, Antigravity and Devin as the model of a session, or as subagents that Pi's agent or one of them starts, several at once | [@pingdotgg](https://github.com/pingdotgg) |
| [Claude Code](plugins/pi-roam-claude-code/README.md) | Claude models in Pi's model picker, through the Claude Code CLI | [@earendil-works](https://github.com/earendil-works) |
| [Antigravity](plugins/pi-roam-antigravity/README.md) | Antigravity's models in the model picker, and conversations with its own agent | [@Rahularya01](https://github.com/Rahularya01) |
| [Pull requests](plugins/pi-roam-pull-requests/README.md) | Each session's GitHub pull request: its status in the sidebar and under the message box, and all of it in a tab | [@mgratzer](https://github.com/mgratzer), [@dbachelder](https://github.com/dbachelder), [@IgorWarzocha](https://github.com/IgorWarzocha) |
| [Usage](plugins/pi-roam-usage/README.md) | What is left of your Claude Code, Codex and Antigravity plan limits | |
| [Shell](plugins/pi-roam-shell/README.md) | Agents run commands in the background and are told when they end; you see what runs and stop it | [@badlogic](https://github.com/badlogic) |
| [Secrets](plugins/pi-roam-secrets/README.md) | API keys your agents use in commands without seeing them, and logins and notes for yourself | [@T3-Venture-Labs-Limited](https://github.com/T3-Venture-Labs-Limited) |
| [Connections](plugins/pi-roam-connections/README.md) | Gmail, Google Drive, Notion and other services for your agents: you decide what they may do, and see each mail before it goes out | [@matthias](https://github.com/matthias) |
| [Visuals](plugins/pi-roam-visuals/README.md) | Agents answer with a small chart, flow or comparison drawn in the chat | [@ram4-dev](https://github.com/ram4-dev) |
| [Annotations](plugins/pi-roam-annotations/README.md) | Comment on passages of any messages in a chat, and send all your comments with your next message | |
| [Council](plugins/pi-roam-council/README.md) | Put a question to several models at once: they answer alone, read each other without names, and you get what they agree on and what stays disputed | |
| [Checklist](plugins/pi-roam-checklist/README.md) | The steps an agent works through, always in reach above the message box; you add, change and tick off steps too | [@utsengar](https://github.com/utsengar) |
| [Vision](plugins/pi-roam-vision/README.md) | Agents whose model can't see pictures ask one that can, about a screenshot or an attached picture | [@thelaggingway](https://github.com/thelaggingway) |
| [Generative UI](plugins/pi-roam-genui/README.md) | Agents answer with tables, forms, choices and a panel you can use, drawn in the chat | [@T3-Venture-Labs-Limited](https://github.com/T3-Venture-Labs-Limited), [@omdsh-dev](https://github.com/omdsh-dev) |
| [Pi Roam Live Voice](plugins/pi-roam-live-voice/README.md) | Talk to Pi or dictate with OpenAI, Grok or Gemini; a forgotten call hangs up by itself | [@IgorWarzocha](https://github.com/IgorWarzocha) |
| [Tidy](plugins/pi-roam-tidy/README.md) | Archive finished sessions from a list, by a rule or when an agent proposes it, and get them back | |
| [Machines sidebar](plugins/pi-roam-machines-sidebar/README.md) | The sidebar as projects and chats from every machine, the same project on several machines as one | [@githubnext](https://github.com/githubnext) |
| [Guests](plugins/pi-roam-guests/README.md) | Call agents that live elsewhere, such as your Grok Bots, into a chat with `@`; they answer there under their own name | [@IgorWarzocha](https://github.com/IgorWarzocha) |
| [API](plugins/pi-roam-api/README.md) | Work with sessions from scripts: a small HTTP API with keys you make, limit and revoke, and a command-line client | [@thelaggingway](https://github.com/thelaggingway) |

**Inspired by** names the people and projects whose ideas or code are in a plugin, sometimes for one feature only. [License](#license) lists where code or artwork was used; each plugin's README says more.

## Install

A plugin runs with access to all of your Pi's data: install only the ones you will use.

```sh
git clone https://github.com/Yoliani/pi-roam-stack
cd pi-roam-stack
pi-roam plugin install ./plugins/pi-roam-captains
```

All of them at once: `pi-roam plugin install git:github.com/Yoliani/pi-roam-stack`.

## Contribute

[CONTRIBUTING.md](CONTRIBUTING.md) says how to set up, check and send a change.

## License

[MIT](LICENSE). Each plugin has its own `LICENSE`, which also names the others whose work is in it:

- [Claude Code](plugins/pi-roam-claude-code/LICENSE) is a port of [earendil-works/pi-claude-code](https://github.com/earendil-works/pi-claude-code).
- [Connections](plugins/pi-roam-connections/LICENSE) is a copy of Matthias Platzer's [pi-roam-connections](https://github.com/matthias/pi-roam-connections), with parts and logos by others ([notices](plugins/pi-roam-connections/THIRD-PARTY-NOTICES)).
- [Pi Roam Live Voice](plugins/pi-roam-live-voice/LICENSE) is a port of Igor Warzocha's plugin in [howaboua-agent-stuff](https://github.com/IgorWarzocha/howaboua-agent-stuff).
- [Guests](plugins/pi-roam-guests/LICENSE) has parts adapted from Igor Warzocha's plugin of that name in the same repository.
- [Visuals](plugins/pi-roam-visuals/LICENSE) is based on Ramiro Carnicer Souble's plugin of that name.
- [Pull requests](plugins/pi-roam-pull-requests/LICENSE) has parts adapted from Martin Gratzer's [pull-request plugin](https://github.com/mgratzer/pi-roam-plugins).
- [Automations](plugins/pi-roam-automations/LICENSE) and [Shell](plugins/pi-roam-shell/LICENSE) have parts that follow Mario Zechner's [pi-roam-automation](https://github.com/badlogic/pi-roam-automation).
- [Secrets](plugins/pi-roam-secrets/LICENSE) has parts from Superdao's Secrets in [T3 Venture Labs' plugins](https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins).
- [Captains](plugins/pi-roam-captains/LICENSE-superego) has rules adapted from GitHub Next's [Superego](https://github.com/githubnext/superego), and the avatars of Aditya's [Winkfold](https://github.com/AdityaKodez/winkfold).
- [Agent harnesses](plugins/pi-roam-harnesses/LICENSE) and [Usage](plugins/pi-roam-usage/LICENSE) have logos from [Lobe Icons](https://github.com/lobehub/lobe-icons). The logos are their owners' trademarks.
