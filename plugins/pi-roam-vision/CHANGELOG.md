# Changelog

## [0.1.1]

- **Fixed: OpenCode refused every look** ("Request is missing x-opencode-session"). Each look now carries an id of its own, which links it neither to the session nor to another look.
- A model that can't work without thinking is asked for its lowest level, as Pi does.
- Requests say that they come from Pi, as Pi's others do.

## [0.1.0]

- Agents whose model can't see pictures ask one that can, about files on the machine where they work and pictures attached to the chat: up to 4 at once.
- The model that looks is chosen automatically by price, or by you, for each place. The settings say which provider gets the pictures and about what one costs.
- Agents whose model can see don't get the tool.
