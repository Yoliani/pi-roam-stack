# Changelog

## [0.1.2] - 2026-12-27

### Fixed

- Agents can still post on X after they have read something there. Until now, posting went away after the first search until X was connected again.

## [0.1.1] - 2026-12-27

### New

- While nothing is connected, a button under a new chat leads to your first connection.
- Cmd+K (Ctrl+K) finds your connections: type a service or an address to open where it is connected, or choose **Connections**, **Shared connections…**, **Open a connection…** or **Add a connection**. Your own accounts show only for you.

### Changed

- Connections has an icon of its own, a cable with two plugs, instead of the link that Pi also uses for **Copy link**.

### Fixed

- A Notion account you connect is called "Notion", not "notion". One you connected before keeps its name until you remove it and connect it again.
- The English examples for Gmail and Google Drive use an English sample name.
- Links to chats in the list of what agents did have the theme's link color.

## [0.1.0] - 2026-12-27

### New

- Connections with Gmail and Google Drive: connect, read, search and drafts, with Google's approval questions answered in Pi.
- Connections are personal unless you share them with a place: only their owner's agents use them, in chats nobody else is in, and only the owner answers their questions. Several accounts per service, each with its own rules and activity. Your own are in your settings, on new pages with search. Where a chat isn't private, a button in it opens Share.
- Send mail: switched on per account, off at first, then only after a person has seen the whole mail and said yes; for a personal account only its owner. Never twice after an unclear result.
- A question shows every answer the service offers as a button, and keeps the question and the answer once given.
- Add a service: any public MCP server, found in the integrations.sh directory or by its address, with a rule for each of its tools.
- A rule per kind of action (Allow, Ask first, Never) and a list of what agents did, for each service.
- Real logos for about 160 services, which come with the plugin.
- Approval questions in plain words and little room, for every service you add: one heading that says what will happen, a line for each field, several things as a list to open, and the exact call under **Show details**.
- Notion: pages found, read or created show in the chat with a link to Notion, agents know how to work there, and its page in the settings has example prompts. If you had set its search or read to Allow, choose Allow once more.
- Connector packs: data files that give a service such words, results and skills. How to write one is in `docs/connector-packs.md`.
- gSales: agents search and read customers, offers, invoices, contracts and articles, with tables in the chat. You give the address of your gSales and a REST key. Pi only reads there, whatever the key may do.
- Gmail and Google Drive: agents have instructions for searching, answering with sources and writing mail in your tone, and their pages show what you can ask. They have no new rights.
- LinkedIn: agents publish a post on your own profile, after you have read it whole and said yes. Posting is off until you switch it on, and shared accounts can't post. Reading and company pages aren't included: LinkedIn doesn't open them to such an app. You need an app of your own there, and sign in again every 60 days.
- X: agents search and read posts through X's own server. Posting is off until you switch it on, with a permission of its own; then you see each post whole, how long it is and what it costs, before you say yes. Shared accounts can't post. You need an app and credits at X.
- **Connections** in a place's settings is the same page as in your own: your private accounts, what is shared with the place, and **Add**. It is in Global right after installing.
- gSales, LinkedIn and X stand on the first page, under **Add**.
- Services that only let registered apps in: the page shows the return address to enter there and takes the client ID, and the secret if there is one. You do that once per account.
- Connector packs can describe calls to a REST API, for services without an MCP server, also at an address of your own. Pi asks before each call, what goes out to others is off at first, and nothing is ever deleted.
