# Generative UI

Pi's agents answer with parts you can use, drawn in the chat: a table to sort, a form to fill in, options to pick, a panel beside the chat that stays up to date.

You don't have to learn anything: ask as you always do. The agent decides when a part helps more than text, and you can ask for one, or for none.

- "Compare these three and let me pick one."
- "What would it cost over five years? Let me play with the numbers."
- "Quiz me on this document."
- "Keep the state of the release in the panel while you work."

## The parts

| To | Parts |
| --- | --- |
| Read | text (Markdown, with code and formulas), figures, table, chart (bars, stacked, line), progress, steps, notice, diagram |
| Arrange | columns, tabs, fold |
| Answer | choices, form, buttons, quiz, and rows of a table to tick |

- **A table** sorts by a press on a column's name. A long one has a filter.
- **A line** is read point by point: hover, drag, or use the arrow keys.
- **A form** can calculate as you type or move a slider, without asking the agent. Its formulas are plain arithmetic.
- **A quiz** tells you at once whether you are right, and why.

Several can stand in one answer. What you filled in, sorted or opened stays through a reload, in this browser.

## What a press does

It sends your message, with the words on the button and what you filled in. You see it in the chat like one you typed, and it gives the agent no more permission than typing it would. A message that begins with `/` is put in quotes, so a button can't run a command.

If you can't write in a session, you can't press there either.

## The panel

The agent puts there what it updates as it works. It opens by itself when something new comes, not at each update, so you can close it. Open it again from **+** › **Panel** or from its line in the chat. The tab you are on stays through an update, and so does an answer while its question is the same.

It holds one thing at a time and is kept with the session, so you find it on your other devices.

## What you can rely on

- **Nothing an agent writes runs.** No scripts and no HTML: tags show as text. Pictures show as links, so nothing loads from another site.
- **No form asks for a password, a key or a code.** A field that does is left out, and the form says so. It is found by its words, in the languages in `secrets.ts`: it stops a careless form, not one that means to deceive you.
- **Nothing is lost.** What can't be drawn shows its content as text. Numbers that make no chart show as a table, and a missing value is never a zero.
- **Colour never stands alone**, everything works by keyboard, and screen readers get the same content.
- **It follows your theme**, in light, dark and high contrast, and the width it has.

## Which one draws what

| For | Use |
| --- | --- |
| Text, a plain table, code or a diagram | The answer itself: Pi draws Markdown and Mermaid |
| One chart, flow or comparison to look at | [Visuals](../pi-roam-visuals/README.md) |
| Something to press, sort, fill in or come back to, or several parts together | Generative UI |
| A question the agent can't go on without | The agent's asking tool, which also reaches your Inbox |
| A small app with its own code, or a state people share | Pi's HTML widgets |

The agents' tool says the same in a few words, so they work side by side. None needs another.

## Limits

| | At most |
| --- | --- |
| One answer | 60 parts, 3 levels deep |
| Table | 200 rows, 12 columns |
| Chart | 4 series; 40 bars or 200 points |
| Form | 24 fields, 8 results |
| Quiz | 20 questions |
| Text | 10,000 characters |

- **A part shows once it is written, not letter by letter.** While it is written, the chat says what is being prepared.
- Each time parts are shown costs one more request to the model. The tool adds about 600 tokens to every request.
- Only a session's main agent has the tool. Subagents report in text.
- What you filled in isn't on your other devices. What you sent is, in the chat.
- With the plugin off, the calls stay in the chat but nothing is drawn.
- Tested with a scripted model, not yet with a live one. Conversations of [Agent harnesses](../pi-roam-harnesses/README.md) don't have the tool.

Switch it off in Settings, under **Generative UI**, for the whole Pi or for one place.

## How it differs from the original

The idea is from [Generative UI](https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins/tree/main/genui) by T3 Venture Labs, built on [dsh-genui](https://github.com/omdsh-dev/dsh-genui). No code was taken.

| | The original | This one |
| --- | --- | --- |
| How a part gets into the chat | A code block in the answer, found in the page through React's internal data | A tool whose result Pi draws, through Pi's public API |
| While it is written | Draws as it comes | Shows when it is whole |
| Parts | 62 | 15 |
| What the agent reads | A text in every request, then a guide it opens with a script | One short tool description |
| Its page code | 827 KB, and up to 1.1 MB more for each engine | 52 KB; code, formulas and diagrams use Pi's own libraries, loaded when first needed |
| A press | `[genui-action]` with the agent's own words | Only words you saw |
| The panel | In one browser | With the session |

**Why a tool.** Pi has no way for a plugin to draw a code block of an answer. Finding it in the page can break with each update of Pi, so what is lost is drawing while it is written.

**Left out, and why**

- *Pi or another part does it:* code, changes, JSON, file trees, links, formulas, lists, key and value (a table), badges (a cell's dot), hero, cards, dividers, icons, avatars.
- *They need another site:* pictures, sound, video, maps with streets.
- *Too heavy for what they add:* maps, 3D scenes, ECharts, function plots.
- *For few answers:* social posts, carousels, before and after.
- *A widget does it better:* SVG and anything with its own code.
- *Saving a block as an HTML page.*

## Development

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]
```

`shots` takes pictures of every part on a throwaway Pi, on a desktop and a phone, and fails if something doesn't fit, a press doesn't arrive or the page asks another site for anything. `--beside` loads one more plugin, such as a look.

```text
worker.ts      the tool; its description is the agents' whole guide
spec.ts        reads what the agent gave, for the page and for the tool's answer; the limits
secrets.ts     which fields a form never shows
formula.ts     a form's arithmetic
say.ts         what a press says
panel-doc.ts   the panel's content, in the session's store
drawing.tsx    a call in the chat, and the panel
parts.tsx      each part; chart.tsx, table.tsx and inputs.tsx draw the larger ones
asking.tsx     sends an answer as the person
kept.ts        what a person did in a part, kept in the browser
contract.ts    the tool's name: renaming it loses the parts already shown
```

## License

[MIT](LICENSE).
