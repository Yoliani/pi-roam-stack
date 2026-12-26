# Changelog

## [0.1.0]

- An HTTP API for scripts: list projects, sessions, machines and models, start a session, send it a message, wait for the answer, read the transcript and stop it. It is off until an owner turns it on.
- Keys an owner makes, limits by what they may do and to projects, gives an end date and revokes on the API page in Pi's settings, with when each was last used. A new key only reads.
- It answers only on this device unless you also allow it from outside.
- A message sent with a key says so in the transcript, and to the agent.
- `pi-roam-api`, a command-line client in one file.
