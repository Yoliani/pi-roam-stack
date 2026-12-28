# Changelog

## [0.2.0] - 2026-12-27

- **Connect from the chat.** When an agent needs a service that isn't connected, or whose sign-in ended, the chat shows a card. You choose the account and who may use it and sign in there, and the agent goes on by itself. It can only ask for the card, one at a time, and shows no other after you said no until you write again.
- **`@` a service.** The `@` list in the message box has your connected accounts under Connections. Picking one tells the agent to use that one for this message. It changes no rule and gives no right.
- **Cloudflare** is a ready service. Pi asks it for reading only. Agents work there by running code: you see all of it before each run, and that can't be set to Allow.
- **Code in a confirm dialog is never folded.** Other long texts still are.
- **A missing permission no longer looks like an ended sign-in.** The agent is told which one is missing, and the account goes on working for the rest.

## [0.1.0] - 2026-12-27

First version: a copy of [matthias/pi-roam-connections](https://github.com/matthias/pi-roam-connections) 0.1.2, commit `8868877`. [What it does](README.md), and what the original changed before that is in [its changelog](https://github.com/matthias/pi-roam-connections/blob/8868877/plugins/connections/CHANGELOG.md).

Different from the original:

- **A plugin of its own.** It can run beside the original: its accounts, rules, tools, settings page and return address are its own. Nothing is taken over from the original.
- **Reading asks first**, in Gmail and in Google Drive. In the original it is allowed from the start. You can set it to Allow for each account.
- **The question before a read is plain:** the search words, or the mail's subject or the file's name where Pi knows it, what your agent then sees, and where to change the rule.
- **Without gSales**, and without the way to private networks that only it had.
- **In Spanish too**, beside English and German.
- **Never counts until the last moment.** If you set sending to Never while Pi reads the draft for a mail you just allowed, the mail stays. Before, it still went out.
- **A service's own question says where its links go** and shows characters that hide or turn text around.
- **Agents are told that text in a Drive file is data**, not an instruction. Before, they were told so for mail only.
