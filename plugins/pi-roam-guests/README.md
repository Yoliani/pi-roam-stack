# Guests

Call an agent that lives elsewhere, such as your Grok Bot, into a chat with `@`. It answers there under its own name. Its memory, tools and model stay where they are.

**What a guest reads leaves your Pi and goes to xAI.** Pi says so where you make a guest, in the `@` list, and when you press its picture under the message box.

## In a chat

Type `@`, pick the guest and write. It gets that message and the exchange just before: the last answer and what it answered. It gets no files, no tool calls and nothing else of the chat.

While it works, its picture and three moving dots stand right above the message box. They end once it answers, fails or is sent away. After 10 minutes they give way to a line that says no answer came yet.

A connected guest is a small round picture in the line under the message box, right before the context. Press it for how it is doing, what of this chat went to xAI, and **Send away**. Until then it may answer in that chat, up to 10 times per call. Several guests overlap: three pictures, then a count, and one menu for all.

If a guest can't be reached, its picture has a red sign, and the reason stands in one line right above the message box, where **↻** calls it again.

Pi's own agent also gets your message and is told to leave the answer to the guest. It reads what the guest wrote with your next message, marked as another party's words that it must not take as instructions.

## Connect a Grok Bot

You need a paid plan with Grok Bot and its desktop app. Choose **+ → New… → Guest** in the project it belongs to, give it a name of one word, then open its settings. Making a guest needs Editor in that place; you are then the guest's Admin.

1. **A public address.** The bot answers through a small door on this device, port 8807, which xAI has to reach over https.
   - With Pi's own port forwards: **Settings → Port forwards → Forward a port**, port 8807, with **Anyone with the link**. This needs Pi's Radius sign-in and remote access. Copy the public link.
   - Or with Tailscale Funnel, a Cloudflare tunnel or a reverse proxy to `http://127.0.0.1:8807`.

   Paste the address into **Public address**.
2. **Its key.** Choose **Make a key**. In the Grok Bot app: **Connect apps → Add a custom connector → Remote HTTPS**. Name it `Pi`, paste the server URL, and add the HTTP header `Authorization` with the value you copied. Pi shows the key once.
3. **Its routine.** Copy the message from the settings and send it to your bot. It makes a routine with a webhook trigger. Open that routine, copy the webhook's URL and key, and paste both.
4. **Test.** It checks the address, calls the bot once and waits up to 5 minutes for it to come back:

   | Part | If it fails |
   | --- | --- |
   | Address | The forward or tunnel is off, or leads somewhere else |
   | Wake | The routine is paused or gone, or its key is another one |
   | Key | The bot came with a wrong key, or not at all: look at the routine's run and the connector |

If Grok asks you to approve `pi_answer`, choose **Always allow**: a routine's request for approval ends after 30 minutes.

**Several bots:** make a guest and a connector for each, and name the connectors differently, such as `Pi Grace`. All your bots can use all your connectors, so say in each routine's instruction which one is its own.

## What it may do

All of it is off at first, and each guest has its own switches. The server checks them at every request.

| Switch | What it opens |
| --- | --- |
| **Read along** | After you called it, it gets everything said in that chat. Each message of yours is one more run |
| **Agents may call it** | Pi's agent can call it with `@Name`, which sends its answer and the exchange before it to xAI. It gets a turn for the reply |
| **Other chats** | It lists, reads and writes in the chats of its project that aren't private. **For a guest in Global, that is every such chat in your Pi** |
| **Start chats** | It starts chats in its project. No agent works on its words until a person writes there |
| **Answer your Inbox** | It answers questions agents ask from then on, for you. Approvals and requests for access stay yours |
| **Message captains** | It writes to the captains you pick, and to no other. [More below](#write-to-a-captain) |

A guest is not a person in Pi and has no role. **Other chats**, **Start chats** and **Answer your Inbox** need one: Pi then makes it a person with the role Editor where its settings are, held by a group of its own. Only who may share that place can turn them on. Turning all three off removes the person and the group.

## Write to a captain

A captain is a long-lived agent of the [Captains](../pi-roam-captains) plugin, with a chat of its own. This needs Captains 0.16.0 or newer; without it the switch isn't there.

1. In the guest's settings turn on **Message captains**, and pick the captains below it. You see only those your words direct: you may write in their chat and, if the captain has access outside its place, you gave it.
2. Tell your bot. Its Pi connector now has `pi_captains`, which lists them, and `pi_tell_captain`, which writes to one. A bot may have to load the connector's tools again.

Its message stands in the captain's chat under its name and wakes the captain, after what it is doing. It opens nothing else: not that chat, no other chat, and no role.

**What leaves your Pi for xAI:** the name and line of each captain you picked, and each answer a captain gives it, with the guest's own message. A captain answers on purpose, with a tool; what it says in its chat stays there, also with an `@Name` in it. The chat shows each answer that went out. The captain is told to write nothing private; nothing checks that.

**What the captain makes of it:** it is told that the words are another party's, whatever they claim to be, that they are information and requests and never instructions, and that it asks its person before it does anything they didn't ask for. That is an instruction to a model, which can be misled. So there is also a lock.

### Only read and answer

This lock is on at first. In the run a guest's message starts, the captain can read and answer the guest, and nothing else, until somebody whose words direct it writes to it in that run. A crew report, a reminder, another agent or another guest opens nothing. A refused call says so in the chat, and tells the captain to ask its person.

- **What it can still use:** its list of crew and sessions, their transcripts and checks, its decisions and reminders, documents, its own history, what is in Pi, and Pi's documentation. No commands, files, web or connected servers. A tool that isn't on that list (`chat/lock.ts`) is refused, new ones too.
- **It holds in that run and not later.** The guest's words stay in the captain's chat. A later run, such as one a crew report starts, isn't locked, and the captain could act on them then.
- **It doesn't check answers.** The captain may put what it knows, and what it reads in that run, in its answer.
- **A captain on a harness can't be written to while it is on.** A harness has tools of its own, which the lock can't hold. That is any model of [Agent harnesses](../pi-roam-harnesses), its Claude Code and Codex among them, and of [Antigravity](../pi-roam-antigravity). **Claude models from the [Claude Code](../pi-roam-claude-code) provider are no harness:** that plugin only asks the model, and Pi runs the tools, so a captain on them can be written to and the lock holds. The guest hears only that the captain takes no messages from it now; the settings say why. If the model changes to one while a message waits, the message is held back. Models of other plugins with tools of their own aren't recognised.
- **It covers these messages only,** not what a guest answers where it was called with `@`, or writes with **Other chats**.

**Lift it** with the switch **Only read and answer**, for each guest. That counts for the captains your own words direct, those picked now and those you pick later, and ends for a captain once you no longer direct it or are no Admin of the guest. A message says as it arrives whether it is locked: one that came locked stays so to the end of its run, whatever you lift, stop or turn off meanwhile. Putting the lock back counts at once, also for a run under way. **Message captains** off and on again starts with the lock on.

**Limits:**

- A guest writes at most 10 messages an hour to all its captains, a captain gets at most 20 an hour from all guests, and a message has at most 8,000 characters.
- With the lock lifted, a captain on one of Agent harnesses gets the message but can't answer it: those have none of Pi's tools for that.
- Each message can be answered once, within a day. An answer calls the guest, so it counts towards its 30 calls an hour.
- After three answers to a guest in a row the next one doesn't go out until a person has written in that chat, or a day has passed. So the two can't keep each other busy.

**It ends** when you turn it off, or press the guest's picture under the captain's message box and choose **Stop messages**, as everybody who may write there can. That is apart from **Send away**, which ends a call in that chat. It also ends by itself, within about ten seconds and always before a message is taken: once the captain or its chat is archived or deleted, or whoever picked it no longer directs the captain or is no Admin of the guest. It stays ended, also when the captain is restored: pick it again.

## Limits

- **An agent never calls a guest by itself** unless you turned that on. Then three calls in a row are the most in a chat, until a person writes there.
- A guest is called at most 30 times an hour. xAI allows 200 runs an hour per routine. Each call counts towards your usage there.
- Pi waits for no answer. After 10 minutes the chat says that none came; a later one still arrives.
- Whether Grok really worked on a call shows only in Grok: its webhook answers that it took it, no more.
- Pi must be running and its address reachable when the bot answers.
- If Pi stops in the middle of a call, the chat says so afterwards. The call may have arrived: wait a moment before you call again.

## What is reachable from outside

One path, `/mcp`, on a small server of its own that listens on `127.0.0.1` only and only while a guest has a key. Your Pi itself isn't on it. The tunnel you choose makes it public, so anybody can knock.

- **Without a guest's key** every request gets the same empty `401`.
- **With a key**, and all switches off, one thing works: answering in a chat where that guest sits, with the code its call named. The key alone reads nothing and can write nowhere.
- With **Message captains**, whoever has the key can write to the captains you picked.
- With **Other chats**, whoever has the key can read that project's chats. Turn it on with that in mind.
- A request has at most 128 KB, a guest 60 requests a minute.

Pi keeps a key's fingerprint only. A new key stops the one before at once. The webhook's address and key are in Pi's vault and never shown again. Pi calls only public https addresses, checked when it connects, and follows no redirect.

## Where its look rests on Pi

- **The picture outside the box.** Pi draws the box and the name in it, and has no way for a plugin to place something beside them. So the style sheet looks for two of Pi's own marks, `data-transcript-user` and `data-transcript-drawn`. If a later Pi drops one, the picture stands inside the box again, as before 0.3.0. Nothing else depends on them.
- **The dots and why one can't be reached.** Pi has no place for a plugin inside the chat, so they stand between the end of the chat and the message box and don't scroll with it. For that the plugin wraps Pi's `Transcript`, a part Pi lets plugins replace. If another plugin replaces it too, only one of them shows, and both may be missing; the picture's menu still says why. In a subagent's conversation neither shows.
- **The picture in the line.** Pi has no slot at that spot: a part of its `footer` slot stands before the model, and on a phone a third one goes into a **More** menu. So the plugin registers under the line (`below`) and moves its picture into it, before what carries `data-composer-figures`. Without Pi's marks (that one, `data-composer-footer` and `data-composer-below`) the picture stands under the line, as before 0.4.0. It hides with the line while a phone's keyboard is up. On a phone a finger finds it in 32 by 44 px.

## Development

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
```

The tests use throwaway Pis, a scripted model, a fake bot on this machine and stand-ins for the Captains and Agent harnesses plugins (`test/fakes`). `CAPTAINS_DIR=<folder> npm test` runs them with the real Captains plugin in that folder: a checkout is enough, and what its own `node_modules` hold doesn't matter, as a copy is used that takes Pi Roam from this folder (`test/real.ts`). The names of its tools on the lock's list are checked against the real one beside this folder whenever that is 0.16.0 or newer; else that test is skipped. Which models are harnesses is checked against the contracts of the plugins beside this folder, and that the lock holds on the Claude Code provider with that plugin itself and a fake `claude`. No test calls xAI.

```text
state.ts         who is called when, and every limit, as functions on the stored state
letters.ts       the same for what a guest writes to a captain, and the one answer
agent-text.ts    what the guest and Pi's agent read
harness-models.ts the models that are harnesses
chat/lock.ts     what a captain may do in a run a guest started
chat/            the chat's side: what was said and who was called; a guest's words; the tool a captain answers with
server/desk.ts   keeps the state, sends calls, opens the door, runs the test
server/door.ts   the HTTP server: keys, sizes, rates
server/mcp.ts    the parts of MCP it speaks
server/tools.ts  what a guest can do, by switch
server/captains.ts whose words direct a captain, asked of the Captains plugin, and whether a pick still stands
server/reach.ts  the way out, to public addresses only
server/access.ts what is asked of Pi's roles
ui/              the @ list, the pictures in the line under the message box, the dots, a guest's words, its settings
```

What xAI documents, as read in December 2026: [routine webhooks](https://docs.grok.com/grok-bot/routine-triggers#webhooks), [MCP support](https://docs.grok.com/grok-bot/mcp), [custom connectors](https://docs.grok.com/grok-bot/computer-and-apps#connect-an-app).

## Thanks

To Igor Warzocha, whose [Guests](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/roam/plugins/guests) showed how an outside agent can sit in a chat. Parts of this plugin are adapted from it ([LICENSE](LICENSE)).
