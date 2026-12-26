# Threat model

Who could read a key kept by this plugin, what stops them, and what nothing here stops. Written before the code; the tests named below hold it to its word.

**In one sentence:** the plugin keeps values out of chats, models, logs and stored data, and so prevents accidents and careless agents. It is no lock against an agent that means to take a key it may use.

## What is protected

The values. Names, what a key is for, where it may be used and when it was last used are not secret: they are stored in the clear and agents read the names and purposes of the keys they may use.

## Who can read a value

| Who | Can they? | What decides |
| --- | --- | --- |
| **The owner of the Pi** | Yes, with Show or Copy | Checked on the server at every call, never on the page |
| **Other people on this Pi** | Not through the plugin: no list, no Show, no Save | The same check. But who may write in a session can ask its agent to use a key, and a person who may open a terminal on this machine is in the row "Programs run as you" |
| **An agent, through its tools** | No tool answers, changes or deletes a value | Its session gets names and a command's hidden output, nothing else |
| **An agent that means to** | **Yes, any key it may use** | It decides what the command does. A command can send the key anywhere, write it to a file, or print it in a form that isn't recognised |
| **An agent on this device that goes around the tools** | **Yes, any key** | It runs as you. Pi's encrypted data and, with the file vault, the key that opens it are files you may read. With macOS Keychain the key isn't in a file, but a program run as you can still ask for it |
| **An agent that may work only on other machines** | Only keys you allowed on other machines, and only those its session may use | It has no way to Pi's data there. Only then is the scope a real limit. As Pi comes, a session's agents may also work on this device and can move there: then the row above holds |
| **Other plugins** | **Yes** | A plugin's server code runs inside Pi with all its data. The plugin offers them no way in, but can't keep them out |
| **Another machine you allowed** | Yes, while a command runs | Its administrator and programs of the same account can read a running program's environment |
| **Radius**, for a machine reached through it | It could | The connection is encrypted up to Radius and from there on, not from end to end |
| **Programs run as you on this device** | Yes, while a command runs | They can read a running program's environment, and Pi's files |
| **Who has a backup** | Not without the vault's key | Backups hold encrypted values and never the key |

## Where a value is, and isn't

| Place | A value there? |
| --- | --- |
| Pi's database | Only encrypted, by Pi's own vault (AES-256-GCM). This plugin has no encryption of its own |
| This plugin's table | No. It holds an opaque ticket for the vault |
| The chat, the model's input, the request card as stored | No. The request and its answer have no field for it |
| The page | Only while you type it or it is shown: 30 seconds at most, less when you close the list. Never in the address, a draft or the browser's storage |
| A session's worker | No. The server starts the command itself and hides values before the output leaves it |
| Logs, traces, error texts | No. Objects that carry a value are served without traces, and refusals name the key, never its value |
| The disk of the machine a command runs on | Not by the plugin: the value travels in Pi's encrypted connection and goes into the command's environment. What the command writes is its own doing |
| The process list | Not by the plugin. A command that puts the key on another program's command line shows it there (`curl -H "Authorization: Bearer $KEY"`). Agents are told the form that doesn't; nothing makes them use it |

## Hiding values in output

Before output leaves the server, everything that looks like a key given to that command becomes `[hidden NAME]`.

**Recognised:** the value itself; any 12 characters in a row of it, so also one line or a cut piece of a longer key; upper or lower case; broken over lines, spaced or coloured; and the same in base64 (also as part of a longer text, as in Basic authentication), hexadecimal, URL, JSON and HTML form.

**Not recognised:** fewer than 12 characters in a row; reversed, encrypted, compressed or hashed; base32; encoded twice; mixed with other characters. A value shorter than 12 characters is recognised only whole. A value under 4 characters isn't accepted.

**Not covered at all:** what a command wrote to a file and another tool reads later, what a program it left running prints, and terminals.

It can also hide too much: a long value that contains an ordinary address hides that address in the output too.

## What only a real lock would prevent

An agent that may use a key can take it. Preventing that needs the key to stay out of the command altogether: a proxy that adds the key to requests for named addresses only, or keys that expire and can do little. This plugin does neither. So:

- Give agents keys with few rights and a spending limit, and make them separate from your own.
- Prefer "Only in" a project over everywhere.
- Switch the tools off in places you share with people who shouldn't cause a key to be used.
- If a key may have leaked, replace it where it was issued. Deleting it here takes it from nobody who has it.

## A request can lie

An agent misled by a web page can ask for a key with a good reason and a wrong link. The card shows the link's whole host name and opens nothing by itself. Paste a key only if you know why it is needed.
