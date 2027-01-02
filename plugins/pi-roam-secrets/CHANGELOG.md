# Changelog

## [0.3.0]

- **The sidebar's row has a new shape:** the key stands on a quiet tile, and the row is as high as the others. It stands below My automations.

## [0.2.0]

- **Logins:** a title, website, user name, password and note. Copy the user name and the password each by itself, and generate a password in the form.
- **Secure notes:** a title and a longer text.
- **One list** for keys, logins and notes, with search and a filter by kind. Search finds names and titles.
- **Private at first:** agents and plugins aren't told of your notes and logins. You can let agents use a login in commands, in chosen projects and on chosen machines. Its password is hidden in the output. Notes are never for agents.
- Only titles are in the clear. A login's website, user name, password and note, and a note's text, are encrypted in Pi's vault.
- A form with a login or a note in it is covered after 30 seconds without typing.
- What you type for a key goes back to dots after 30 seconds, or when you leave the tab.
- Fixed: a command that waited for its machine still got a key you took back meanwhile, and a plugin one whose value was still being opened.
- **Two tabs, or a slow one:** what you do is done only to what you saw. If something was changed elsewhere meanwhile, nothing is saved or allowed, what you typed stays, and you see how it is now. Before, a card could allow more than it said, and a project taken back could come back.
- A page allows more only once everything that touches is on it: projects, machines and plugins. Projects and machines can be taken back also when a list can't be read; a plugin once the plugins are there.
- A project that is archived or gone is listed on the page of a key or login still allowed there, to take back.
- Fixed: many short values held up all of Pi for moments at a time while they were looked for in an output.
- A card that offers a key to one project more names the other machines and plugins that come along.
- The form for a new value says who gets it.
- Fixed: values are hidden in every way addresses, HTML and JSON can encode them, and accented letters in the other case.
- Fixed: a command's output with thousands of unfinished terminal titles held up all of Pi for seconds.
- "Only in…" says that a key is still allowed everywhere until you choose a project.
- The list shows all your keys at once, without "Show more".
- **There is no way back to 0.1.2:** it refuses to open the data once this version ran. Your keys and permissions stay as they are.

## [0.1.2]

- Secrets stands above the captains in the sidebar.

## [0.1.1]

- **Secrets in the sidebar**, for the owner of the Pi.
- **Other plugins can ask for a key.** One gets it only if you allow that plugin for that key, on the key's page or with its card, and you can take it back. This keeps order; it is no lock against a bad plugin.
- **Changed: each machine is allowed by itself.** A key that was allowed on all other machines is allowed on none after this update: allow the ones you need on the key's page.
- **Changed: a value has at least 8 characters**, as a shorter one can show in a command's output in base64. Shorter ones saved before stay and still work, but replace them.
- **Changed: agents run no command with a key where "Run commands" is off in Coding tools.**
- A card says exactly what it allows before you press, and allows only that: which projects, or everywhere, and which machine. For a chat or a plugin in no project nothing is chosen until you do. Two projects of one name are told apart, and a new name shows at once.
- Fixed: a value with invisible characters wasn't hidden in a command's output. Such characters are now named and refused when you save.
- An accented letter counts as one character towards the 8 a value needs.
- Fixed: accented letters are hidden in both of their Unicode forms.
- Fixed: values are also hidden as HTML's `&apos;` and in Go's JSON.
- Fixed: a long key no longer holds up Pi while it is looked for in an output.
- Fixed: a value no longer shows if you left the tab while it loaded.

## [0.1.0]

- Agents ask for a missing API key with a card. You paste it, and they use it in commands without seeing it.
- One list of your keys, from ⌘K and Settings: add, show, copy, replace and delete. Only the owner of the Pi can.
- A key is for the whole Pi or only for chosen projects. If you have one already for another project, the card offers it.
- A key stays on this device unless you allow it on other machines.
- Values are kept by Pi's own encrypted vault; no other program is needed.
- Values are hidden in a command's output, also encoded, wrapped, cut or as one line of a longer key.
- In English and Spanish.
