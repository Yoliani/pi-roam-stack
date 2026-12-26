# Changelog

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
