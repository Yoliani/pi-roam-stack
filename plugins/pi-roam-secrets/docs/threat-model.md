# Threat model

Who could read a key, a login or a note kept by this plugin, what stops them, and what nothing here stops. Written before the code; the plugin's tests hold it to its word.

**In one sentence:** the plugin keeps values out of chats, models, logs and stored data, and so prevents accidents and careless agents. It is no lock against an agent that means to take a key it may use, nor against any program that runs as you.

**What it is not:** a replacement for your password manager. It has no master password, so whoever can use your unlocked computer or your signed-in Pi can read all of it. It fills in no page, syncs to no phone, warns of no leaked password and holds no passkeys. Keep your bank, your mail and what resets other passwords in a password manager.

## What is protected

| Kind | Encrypted | In the clear, in Pi's database and its backups |
| --- | --- | --- |
| **Key** | Its value | Name, what it is for, where it may be used, its machines, when it was saved and last used |
| **Login** | Website, user name, password and note, as one value | Title, and when it was saved. Once agents may use it, also its name for them, its projects and machines, and when it was last used |
| **Note** | Its text | Title, and when it was saved |

- **A title is not secret.** The form says so. The list has to show something without opening every value, so search finds titles, and not websites, user names or notes.
- Agents read the names and purposes of the keys they may use, and the names and titles of the logins you allowed.

## Who can read a value

| Who | Can they? | What decides |
| --- | --- | --- |
| **The owner of the Pi** | Yes, with Show or Copy | Checked on the server at every call, never on the page |
| **Other people on this Pi** | Not through the plugin: no list, no Show, no Save | The same check. But who may write in a session can ask its agent to use a key, and a person who may open a terminal on this machine is in the row "Programs run as you" |
| **An agent, through its tools** | No tool answers, changes or deletes a value. Notes, and logins you didn't allow, aren't mentioned | Its session gets names and a command's hidden output, nothing else. It runs no command where a person switched "Run commands" off in Coding tools |
| **An agent that means to** | **Yes, any key or login it may use** | It decides what the command does. A command can send the key anywhere, write it to a file, or print it in a form that isn't recognised |
| **An agent on this device that goes around the tools** | **Yes, everything: keys, logins and notes** | It runs as you. Pi's encrypted data and, with the file vault, the key that opens it are files you may read. With macOS Keychain the key isn't in a file, but a program run as you can still ask for it |
| **An agent that may work only on other machines** | Only keys and logins you allowed on that machine, and only those its session may use | It has no way to Pi's data there. Only then is the scope a real limit. As Pi comes, a session's agents may also work on this device and can move there: then the row above holds |
| **Another plugin you allowed for a key** | Yes, that key, each time it asks | You allow it on the key's page or on its card, and can take it back. See below |
| **Another plugin you didn't allow**, and any plugin for a login or a note | Not by asking: it can ask for keys only. **Yes, by going around** | A plugin's server code runs inside Pi with all its data. This plugin refuses it, but can't keep it out |
| **A machine you allowed for a key or a login** | Yes, while a command runs. You allow each machine by itself | Its administrator and programs of the same account can read a running program's environment |
| **Radius**, for a machine reached through it | It could | The connection is encrypted up to Radius and from there on, not from end to end |
| **Programs run as you on this device** | **Yes, everything, at any time** | They can read Pi's files, the vault's key among them, and a running program's environment |
| **Who uses your unlocked computer or your signed-in Pi** | Yes, everything | Nothing asks for a password again |
| **Who has a backup** | Not without the vault's key | Backups hold encrypted values and never the key |

## Where a value is, and isn't

| Place | A value there? |
| --- | --- |
| Pi's database | Only encrypted, by Pi's own vault (AES-256-GCM). This plugin has no encryption of its own |
| This plugin's tables | No. They hold an opaque ticket for the vault, what the table above lists, and which plugins may read which key |
| A plugin you allowed | In its memory, as long as it keeps it. Plugin makers are told to keep it nowhere; nothing makes them |
| The chat, the model's input, the request card as stored | No. The request and its answer have no field for it |
| The page | While you type it, or for 30 seconds once shown, less when you close the list or leave the tab. A login's page shows its website and user name for 30 seconds as it opens; its password and note wait for Show. A key or a password you type shows as dots; made readable, it goes back to dots after 30 seconds or when you leave the tab. Never in the address, a draft or the browser's storage |
| The page, while you change a login or a note | Its text is in the form. After 30 seconds without a key press, or when you leave the tab, the form is covered until you go on. The old password isn't loaded: an empty field keeps it |
| Programs that help people use the computer | **Yes, while you type.** Screen readers and other programs you allowed to read the screen get the text of a field that shows dots. Only a real password field keeps it from them, and that one makes browsers offer to save it |
| The browser's own password store | No. The field is no password field, so browsers have no reason to offer to save it. An extension that reads every page can still see what you type or show |
| The clipboard | After Copy, until something else is copied. Clipboard managers and other devices with a shared clipboard may keep it |
| A session's worker | No. The server starts the command itself and hides values before the output leaves it |
| Logs, traces, error texts | No. Objects that carry a value are served without traces, and refusals name the key, never its value |
| The disk of the machine a command runs on | Not by the plugin: the value travels in Pi's encrypted connection and goes into the command's environment. What the command writes is its own doing |
| The process list | Not by the plugin. A command that puts the key on another program's command line shows it there (`curl -H "Authorization: Bearer $KEY"`). Agents are told the form that doesn't; nothing makes them use it |

## Notes and logins

Both are private when you save them. Agents and plugins aren't told that they exist: the agents' tools and the plugins' way in read the table of keys, and these are in another. Only the logins you allowed are added for agents.

**A note** can't be allowed for agents in this version.

**A login** can, by you alone, on its page: with a name for commands, everywhere or in chosen projects, and on this device only unless you allow another machine.

- An agent then sees that name and the title. A command gets `NAME_USERNAME`, `NAME_PASSWORD` and, if there is a website, `NAME_URL`.
- **The password is hidden in the output.** One with fewer than 8 characters, or with characters no one sees, can be kept, but not allowed for agents. You also can't change an allowed login's password to such a one.
- **The user name is hidden only from 8 characters on**, spaces not counted. A shorter one, such as `admin`, would hide ordinary words. The website isn't hidden.
- The login's note is never given to a command.
- **A command with a login can do what you can on that site**, as far as the site lets a program sign in: change the password, buy, delete. A key can often be limited, a password can't. Prefer a key, or an account made for the agent.
- Taken back, the name, projects and machines are deleted. Commands that already run go on with what they have.

**A generated password** is made in the page with the browser's cryptographic random numbers. It has at least one letter of each case, a digit and, if you like, a symbol, and every such password is equally likely.

## Plugins that ask for a key

A plugin's server code can ask for one key by its name, saying why. It gets the value only if you allowed that plugin for that key.

- Every key starts with no plugin allowed. Allowing one says nothing about the others, nor about another key of the same name.
- The answer for a key that isn't there, isn't allowed or is kept to another project is the same: nothing. A plugin can't find out which keys you have.
- A permission holds wherever the key may be used: allow the key in another project later, and the plugin can read it for that one too. And allowing a key in a project from a plugin's card also lets the agents there use it. The card says so.
- A plugin says for which project it asks. Without one it gets only keys for everywhere. Of two keys of one name the nearer project's counts, and if that one isn't allowed, the other isn't given in its place.
- Taken back, the next request gets nothing, and neither does one whose value is still being opened. **A value a plugin already got can't be taken back**: it may still have it in memory, or have stored or sent it. Replace the key where it was issued.
- It can't list, change or delete keys, and gets nothing of a login or a note, not even that there is one. Nothing of this reaches a page or a session's worker: what a plugin does there with a value it got is its own doing.
- A no holds for that plugin and that key's name in every project: a declined card isn't asked again from another one, and neither is a permission you took back. Its other open cards for the key close then, or can only be declined. You can still allow the plugin on the key's page.

**How sure is it which plugin asks?** Pi itself says from which folder a request comes, and this plugin looks up which plugin runs from there. A plugin can't give another name by what it says. But it needn't ask at all: it runs in the same program and could read this plugin's store, the vault or another plugin's memory directly. So the permission keeps order among plugins that play by the rules. **It is no lock.** What protects you from a bad plugin is not installing it.

**A permission belongs to a name.** If you remove a plugin and later install a different one with the same name, that one has the permission. The key's page shows a permission whose plugin isn't installed, so you can take it back.

## Hiding values in output

Before output leaves the server, everything that looks like a key given to that command becomes `[hidden NAME]`. The value and the output are compared the same way: without spaces, line breaks, letter case, colours and characters no one sees.

**Recognised:** the value itself; any 12 characters in a row of it, so also one line or a cut piece of a longer key; upper or lower case; broken over lines, spaced or coloured; in either Unicode form of accented letters, which are recognised in the other case too; and the same in base64 (also as part of a longer text, as in Basic authentication), hexadecimal, URL, JSON and HTML form. In the last three it is read back what each sign stands for, so it doesn't matter which characters a program encodes: `%2F`, a space as `+` or `%20`, `\u003d`, `\x3d`, `&#x3D;`, `&#61;`, and HTML's names for ASCII's signs, for letters with an accent (such as `&eacute;`, `&scaron;`, `&aogon;`) and for a few others (such as `&oslash;`, `&szlig;`).

**Not recognised:** fewer than 12 characters in a row; a letter that becomes two in the other case, such as ß as SS; capital letters of rare scripts that JSON writes as two escapes, such as Deseret; HTML's other names, such as `&alpha;`; reversed, encrypted, compressed or hashed; base32; encoded twice; mixed with other characters; text in which some accented letters are one character and others two. A value of 8 to 11 characters is recognised only whole.

**Not accepted when you save a key, or allow a login for agents:**

- A key with fewer than 8 characters, not counting spaces and an accented letter as one. In base64 only the middle of a value is its own, and of a shorter one too little is left to tell it from other text. Keep a PIN as a login or a note.
- A key with characters no one sees, such as zero width spaces, soft hyphens or control characters. They nearly always come from copying, and the key wouldn't work with them. The form says so and removes them if you like.

**Not stopped:** a command that already runs goes on with its key when you delete the key, take a place or a machine back, or replace the value. One that still waits for its machine gets nothing you took back: what is allowed is checked again right before it starts. Whether agents may run commands at all is checked only when they ask.

**Can be guessed from the time it takes:** an answer for a plugin says nothing about which keys there are, but looking for one that is there can take a little longer. An agent's list takes longer the more keys there are, also those kept to other projects. Your notes and private logins aren't read for it, so their number doesn't show there.

**Not covered at all:** what a command wrote to a file and another tool reads later, what a program it left running prints, and terminals.

It can also hide too much: a long value that contains an ordinary address hides that address in the output too, and so does a user name that is a mail address with a long domain.

## What only a real lock would prevent

An agent that may use a key can take it. Preventing that needs the key to stay out of the command altogether: a proxy that adds the key to requests for named addresses only, or keys that expire and can do little. This plugin does neither. So:

- Give agents keys with few rights and a spending limit, and make them separate from your own.
- Prefer "Only in" a project over everywhere.
- Switch the tools off in places you share with people who shouldn't cause a key to be used.
- If a key may have leaked, replace it where it was issued. Deleting it here takes it from nobody who has it.

## What you see is what you change

The list, a form or a card can be older than what is kept: open in two tabs, or slow to load. Every key, login and note counts its changes: of its value, title, projects, machines, name for agents, and who may read it. The page gets that count in one answer with what it shows and sends it back with what you do there. If it moved since, **nothing is done**: no older text is saved over a newer one, and no agent, machine or plugin gets something you didn't see it would get. A key's page is put together from several answers, and what gives more touches all of them. So nothing more can be allowed until the places, the machines and the plugins are on the page, and the plugins are of the same count as the rest. If the plugins can't be read, nothing more can be allowed. If the machines can't be listed, those allowed are named by their ids. What you typed stays, and you see how it is now before you go on.

Two things don't wait for that, as they give nobody anything: taking back a machine, a plugin or a login, and deleting. They are done whatever changed since. While the page is incomplete, a machine or a login can be taken back too, but a plugin has a switch only once the plugins are there: if they can't be read, press “Try again” first, or delete the key. Taking back a project can be done on an incomplete page too, but not on an older one: the list of projects is sent whole. Deleting deletes a newer text too.

## A request can lie

A card names what it grants before you press, and grants no more: the projects or everywhere, and the one machine. Where it offers a key you have to one project more, it names the other machines and the plugins that come along with that key. The project a chat is in is preset. For a chat or a plugin in no project nothing is preset: Save waits until you choose, and then says where the key will be used. A project is named with those it is in, and with when it was made if two would still read the same. The names follow while the card is open.

A plugin's card names the plugin Pi says is asking; its reason is the plugin's own words. An agent misled by a web page can ask for a key with a good reason and a wrong link. The card shows the link's whole host name and opens nothing by itself. Paste a key only if you know why it is needed.
