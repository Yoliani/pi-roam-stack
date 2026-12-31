# File previews

See the files you attach, in the message box before you send and in the chat afterwards, instead of only their names.

- **In the message box:** a row under the text shows what is attached. A picture is a picture, a text shows its first lines, and any other file is a card with its icon, name and size. A PDF also says how many pages it has.
- **While it uploads:** the preview is there at once, with a bar for how much is uploaded. If it fails, the card says why. **Retry** stays where Pi has it, above the text.
- **Remove:** × on a card takes the file out of the message, as deleting its chip does.
- **In the chat:** the same, larger, above your message. One picture takes its own shape, up to the message's width; several are a grid.
- **Press one** to open what its chip opens: a picture full screen, any other file in a tab beside the chat.

The chip stays in the text, as its place in the sentence says what it is about. It works on a desktop and a phone, with the keyboard and with a screen reader, in English and Spanish.

To turn it off: your name → Preferences → **Preview attached files**. It is your own choice and doesn't change what others see.

## What is shown for each kind

| File | Preview | Read of it |
| --- | --- | --- |
| Pictures: PNG, JPEG, GIF, WebP, AVIF, BMP, ICO, SVG, and HEIC where the browser can | A small copy; of a very long one its upper part | All of it, up to 20 MB and 64 megapixels |
| Text of any kind: code, Markdown, CSV, HTML, logs | Its first lines, as they are written | Its first 16 KB |
| PDF | Name, size and pages | All of it, up to 8 MB, to count the pages |
| Everything else: archives, sound, video, Office files | Name and size | Nothing |

A file that is gone, too large, not yours to read, or on a machine that is off gets a plain card that says so.

## What you can rely on

- **Nothing in a file runs.** A web page is shown as text. A drawing in SVG is drawn as a picture, where its scripts don't run and it can load nothing.
- **Nothing leaves your Pi.** Files come from your own machine through Pi, and no other address is asked.
- **You see only what you may read.** Each file is read as you, through Pi's own `Files`. What Pi refuses you, the card doesn't show.
- **It stays light.** A file is read only when its card is near the screen, two at a time. A photo is decoded once, drawn small and let go. Off the screen, its small copy goes too; the last 40 are kept compressed, so scrolling back is quick. With 24 photos of 12 megapixels in a chat, the page took about 50 MB more at rest than without this plugin, and about 15 MB more at its highest while scrolling (measured once, in Chromium on a Mac).
- **The chat doesn't jump.** A card's height comes from the file's name, before anything is read.

## Limits

- **A PDF's first page isn't drawn.** That takes a library of over a megabyte, or the browser's own PDF viewer once for each card.
- **Files the agent names in its answers** stay as they are.
- **Every file in your message counts**, also one of a project mentioned with `@`. Folders don't.
- **A lone picture too wide for the message** loses a little of its sides, on a phone from a shape of about 5:3: its height is fixed before its shape is known, so the chat doesn't jump. One wider than 5:2 is shown whole, with room above and below. A press always shows all of it.
- A message shows up to 12 previews; more files keep their chips.
- A message that still waits in the queue gets its previews once it is sent.
- Who can only read a chat, and has no message box there, sees no previews in it.
- A file attached while previews were off shows only its name until it is uploaded.
- When several uploads fail at once, each card says that it failed; why is in Pi's notice above the text.

## What it rests on in Pi

Most of it is Pi's public API: the row is a composer part, the draft is read through the message box's own hooks, the files of a message come from the conversation's feed, their content from `Files`, and a press uses Pi's own page of the file mention. It replaces no part of Pi, so it stands beside plugins that do. Tried together with Captains, Guests, Annotations, Checklist, Stacked tabs and a look.

Three things have no public way, so they are read from attributes of Pi's page. Where a Pi update renames one, only this goes:

| Read | For | Without it |
| --- | --- | --- |
| `data-transcript`, `data-row-key`, `data-scroll-anchor`, `data-transcript-user`, `data-mention-type` | Where a sent message is | No previews in the chat |
| `data-chip-id`, `data-upload`, `data-upload-failed` | How an upload goes | The card shows the file without its progress |
| The page's own paste, drop and file picker events | The file behind a chip | The card shows a name until the file is uploaded |

A part of the kind `attach` is registered too. It attaches nothing: it is the one place in a message box that takes no room, and the chat's previews are drawn from there.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]
```

`test:page` and `shots` need Chrome or Chromium. `shots` takes pictures of the main steps on a throwaway Pi, on a desktop and a phone. `--beside` loads one more plugin.

```text
box.tsx         the row in the message box
own.ts          the files of this browser behind the chips, and how their uploads go
sent.tsx        the previews in the chat; attacher.tsx is where they are drawn from
card.tsx        one card: when it reads its file, and what it shows
read.ts         a file read, within its limits; pictures.ts makes small copies, pdf.ts counts pages
kinds.ts        what a file's name says, and every limit
open.tsx        a press on a card
preference.tsx  the person's switch, which server.ts has Pi keep
```

## License

[MIT](LICENSE)
