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
| **An agent, through its tools** | No tool answers, changes or deletes a value | Its session gets names and a command's hidden output, nothing else. It runs no command where a person switched "Run commands" off in Coding tools |
| **An agent that means to** | **Yes, any key it may use** | It decides what the command does. A command can send the key anywhere, write it to a file, or print it in a form that isn't recognised |
| **An agent on this device that goes around the tools** | **Yes, any key** | It runs as you. Pi's encrypted data and, with the file vault, the key that opens it are files you may read. With macOS Keychain the key isn't in a file, but a program run as you can still ask for it |
| **An agent that may work only on other machines** | Only keys you allowed on that machine, and only those its session may use | It has no way to Pi's data there. Only then is the scope a real limit. As Pi comes, a session's agents may also work on this device and can move there: then the row above holds |
| **Another plugin you allowed for a key** | Yes, that key, each time it asks | You allow it on the key's page or on its card, and can take it back. See below |
| **Another plugin you didn't allow** | Not by asking. **Yes, by going around** | A plugin's server code runs inside Pi with all its data. This plugin refuses it, but can't keep it out |
| **A machine you allowed for a key** | Yes, while a command runs. You allow each machine by itself | Its administrator and programs of the same account can read a running program's environment |
| **Radius**, for a machine reached through it | It could | The connection is encrypted up to Radius and from there on, not from end to end |
| **Programs run as you on this device** | Yes, while a command runs | They can read a running program's environment, and Pi's files |
| **Who has a backup** | Not without the vault's key | Backups hold encrypted values and never the key |

## Where a value is, and isn't

| Place | A value there? |
| --- | --- |
| Pi's database | Only encrypted, by Pi's own vault (AES-256-GCM). This plugin has no encryption of its own |
| This plugin's tables | No. They hold an opaque ticket for the vault, and which plugins may read which key |
| A plugin you allowed | In its memory, as long as it keeps it. Plugin makers are told to keep it nowhere; nothing makes them |
| The chat, the model's input, the request card as stored | No. The request and its answer have no field for it |
| The page | Only while you type it or it is shown: 30 seconds at most, less when you close the list. Never in the address, a draft or the browser's storage |
| A session's worker | No. The server starts the command itself and hides values before the output leaves it |
| Logs, traces, error texts | No. Objects that carry a value are served without traces, and refusals name the key, never its value |
| The disk of the machine a command runs on | Not by the plugin: the value travels in Pi's encrypted connection and goes into the command's environment. What the command writes is its own doing |
| The process list | Not by the plugin. A command that puts the key on another program's command line shows it there (`curl -H "Authorization: Bearer $KEY"`). Agents are told the form that doesn't; nothing makes them use it |

## Plugins that ask for a key

A plugin's server code can ask for one key by its name, saying why. It gets the value only if you allowed that plugin for that key.

- Every key starts with no plugin allowed. Allowing one says nothing about the others, nor about another key of the same name.
- The answer for a key that isn't there, isn't allowed or is kept to another project is the same: nothing. A plugin can't find out which keys you have.
- A permission holds wherever the key may be used: allow the key in another project later, and the plugin can read it for that one too. And allowing a key in a project from a plugin's card also lets the agents there use it. The card says so.
- A plugin says for which project it asks. Without one it gets only keys for everywhere. Of two keys of one name the nearer project's counts, and if that one isn't allowed, the other isn't given in its place.
- Taken back, the next request gets nothing. A request already being answered still gets its value. **A value a plugin already got can't be taken back**: it may still have it in memory, or have stored or sent it. Replace the key where it was issued.
- It can't list, change or delete keys. Nothing of this reaches a page or a session's worker: what a plugin does there with a value it got is its own doing.
- A no holds for that plugin and that key's name in every project: a declined card isn't asked again from another one, and neither is a permission you took back. Its other open cards for the key close then, or can only be declined. You can still allow the plugin on the key's page.

**How sure is it which plugin asks?** Pi itself says from which folder a request comes, and this plugin looks up which plugin runs from there. A plugin can't give another name by what it says. But it needn't ask at all: it runs in the same program and could read this plugin's store, the vault or another plugin's memory directly. So the permission keeps order among plugins that play by the rules. **It is no lock.** What protects you from a bad plugin is not installing it.

**A permission belongs to a name.** If you remove a plugin and later install a different one with the same name, that one has the permission. The key's page shows a permission whose plugin isn't installed, so you can take it back.

## Hiding values in output

Before output leaves the server, everything that looks like a key given to that command becomes `[hidden NAME]`. The value and the output are compared the same way: without spaces, line breaks, letter case, colours and characters no one sees.

**Recognised:** the value itself; any 12 characters in a row of it, so also one line or a cut piece of a longer key; upper or lower case; broken over lines, spaced or coloured; in either Unicode form of accented letters; and the same in base64 (also as part of a longer text, as in Basic authentication), hexadecimal, URL, JSON (as JavaScript, Python and Go write it) and HTML form.

**Not recognised:** fewer than 12 characters in a row; reversed, encrypted, compressed or hashed; base32; encoded twice; mixed with other characters; text in which some accented letters are one character and others two. A value of 8 to 11 characters is recognised only whole.

**Not accepted when you save:**

- A value with fewer than 8 characters, not counting spaces and an accented letter as one. In base64 only the middle of a value is its own, and of a shorter one too little is left to tell it from other text. So a PIN can't be kept here.
- A value with characters no one sees, such as zero width spaces, soft hyphens or control characters. They nearly always come from copying, and the key wouldn't work with them. The form says so and removes them if you like.

**Not stopped:** a command that already runs goes on with its key when you delete the key, take a place or a machine back, or replace the value.

**Can be guessed from the time it takes:** an answer for a plugin says nothing about which keys there are, but looking for one that is there can take a little longer.

**Not covered at all:** what a command wrote to a file and another tool reads later, what a program it left running prints, and terminals.

It can also hide too much: a long value that contains an ordinary address hides that address in the output too.

## What only a real lock would prevent

An agent that may use a key can take it. Preventing that needs the key to stay out of the command altogether: a proxy that adds the key to requests for named addresses only, or keys that expire and can do little. This plugin does neither. So:

- Give agents keys with few rights and a spending limit, and make them separate from your own.
- Prefer "Only in" a project over everywhere.
- Switch the tools off in places you share with people who shouldn't cause a key to be used.
- If a key may have leaked, replace it where it was issued. Deleting it here takes it from nobody who has it.

## A request can lie

A card names what it grants before you press, and grants no more: the projects or everywhere, and the one machine. The project a chat is in is preset. For a chat or a plugin in no project nothing is preset: Save waits until you choose, and then says where the key will be used. A project is named with those it is in, and with when it was made if two would still read the same. The names follow while the card is open.

A plugin's card names the plugin Pi says is asking; its reason is the plugin's own words. An agent misled by a web page can ask for a key with a good reason and a wrong link. The card shows the link's whole host name and opens nothing by itself. Paste a key only if you know why it is needed.
