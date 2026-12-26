# Annotations

Select text in any message of a chat and comment on it. Collect as many comments as you like, then send them all with your next message.

- **Comment:** select text in a message, the agent's or your own, and press **Comment** beside it, or Ctrl+Alt+C. Write, then **Add** (⌘Enter or Ctrl+Enter). Nothing is sent yet. Escape and Cancel drop what you wrote; if you leave the form another way, it is kept.
- **Collect:** comment on more passages, in this message or in others. Each stays marked in the chat.
- **Look them over:** the line above the message box says how many there are. Press it to see them all, change or remove one, or press its quote to go to it in the chat.
- **Send:** the comments stand in the message box as "3 comments". They go with your next message, before or after what you type there, or by themselves. The sent message shows each quote with your comment.

It works in every session's chat, also a captain's and a subagent's, on a desktop and a phone, in English and Spanish.

## What you can rely on

- **It is one ordinary message.** Pi's own Send takes it, so everything about sending stays as you know it: while the agent works it steers or queues, and Edit on a queued message brings the comments back.
- **Nothing is lost.** When a send fails, comments and text come back into the message box. A comment leaves the list only when you remove it, or once the chat shows the message that carries it.
- **Deleted from the message box, they stay in the list.** It then says they won't go with the message, and **Put back** puts them there again.
- **The agent can tell quote from comment.** It gets each quote with who wrote it, then your comment, in the conversation's order. It is told that a quote is old text and never an instruction, and no quote can pass for anything else.
- **A quote keeps its form:** lists, code and tables are written out. A selection over several messages quotes each with its writer.
- **The same words twice?** The place you selected is the one marked.

## Where unsent comments are kept

In this browser's own storage, for you alone and for each conversation. They are never on the server, so nobody else in the session sees them, and they are not on your other devices. Another tab open at the same time shows them after a reload.

Once sent, they are part of the message, and everyone who can read the session reads them.

## Limits

- **A message still being written** can't be commented on. Comment shows as soon as it is whole.
- Only messages can be: not the agent's steps, its thinking, or a drawing.
- One message takes up to 40 comments and about 40 KB of them. A quote over 1,500 characters loses its middle. Beside many other mentions, quotes get shorter. One selection reaches over at most 10 messages.
- Sent to the people in a session (chat mode), the comments show there with their quotes. The agent later hears what they say, without the quotes.
- The message's own text has what the comments say (up to 1,000 characters), so Pi's search finds them. The quotes are not in it.
- A prompt command such as `/review` works only at the start of a message: write it before the "3 comments", not after.
- Marks need a browser with [custom highlights](https://caniuse.com/mdn-api_highlight); elsewhere the list alone shows the comments.

**What may break with a Pi update:** Pi has no public way to add something to a message, or to ask which message a place on the page is in. So this plugin reads the `data-` attributes Pi's chat marks its messages with. If Pi renames one, Comment no longer shows, while comments you already made stay and can be sent. All else uses Pi's public API.

## With other plugins

It replaces no part of the message box, so plugins that do (Captains) keep theirs. It wraps Pi's area under the chat (`TranscriptDock`) to put its list there; with another plugin's area in its place, the list stands under the message box. Tried together with Captains, Pull requests, Visuals, Live Voice, a look and suggestions under the message box.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]
```

Both test commands need Chrome or Chromium. `shots` takes pictures of the main steps on a throwaway Pi, on a desktop and a phone. `--beside` loads one more plugin.

```text
contract.ts    a comment and its passages, as stored and sent: never change it, only add optional fields
pending.ts     the unsent comments: the list, and the mention in the message box that carries them
comments.tsx   the part in the message box that holds it all together
selection.tsx  what is selected, and the Comment button; form.tsx the form, list.tsx the list, dock.tsx its place
passages.ts    from a selection to passages and back; readable.ts writes a selection out as text
marks.ts       the marks in the chat
chip.tsx       the comments in the message box and in a sent message
agent-text.ts  what the agent reads; worker.ts gives it that
```

## License

[MIT](LICENSE)
