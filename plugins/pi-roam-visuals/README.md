# Visuals

Pi's agents answer with a small chart, flow or comparison drawn in the chat when seeing beats reading, and write less around it.

- **Bars** compare numbers: each has its name and number beside it, and starts at zero.
- **Lines** show a trend, each named where it ends.
- **Flows** number their steps. Arrows past other steps run beside them: down on the left, back up on the right.
- **Comparisons** set options side by side on the same criteria, with the one the agent recommends.

The agent decides when to draw. You can also ask it to, or tell it not to.

## What you can rely on

- **Missing is not zero.** A missing value says "no data", and a line breaks there. A line whose axis doesn't start at zero says so.
- **Different values never read the same**: numbers get the decimals that tell them apart.
- **Data that can't be drawn** shows as a table, with the reason. For a slip, such as a missing label, the agent may send one corrected drawing; the table stays.
- **Only text and numbers reach the drawing**, each within a limit (`LIMITS` in `visual.ts`). No HTML, no code and no links: a web address shows whole, as text you can't press.
- **Colour never stands alone.** Bars have their names beside them; lines have their own marks and dashes.
- **Every value of a line** opens as a table with "All values".
- **"Copy data"** copies a drawing's values as rows, to paste into a spreadsheet or a document. A text that a spreadsheet would run as a formula gets a `'` before it.
- **Screen readers** get a summary and the data as a table.
- **It moves once**, as it arrives, and not at all if you asked your device for less motion.
- **It follows your theme**, in light, dark and high contrast, and the width of the chat.

## Limits

| Drawing | At most |
| --- | --- |
| Bars | 40 bars, 4 series |
| Lines | 120 points, 4 series |
| Flow | 12 steps, 12 ways out of each |
| Comparison | 4 options, 12 criteria |

- Only a session's main agent draws. Subagents report in text.
- With the plugin off, a drawing's step still holds its data, but nothing is drawn.
- The tool adds about 600 tokens to every request, and each drawing one more request to the model.

## With other model providers

| Where the model runs | Draws |
| --- | --- |
| A model Pi calls itself | Yes, tested with a scripted model |
| [Claude Code](../pi-roam-claude-code/README.md) models | Should work, untested with a live model |
| [Antigravity](../pi-roam-antigravity/README.md) models | Should work, untested with a live model |
| Conversations of [Agent harnesses](../pi-roam-harnesses/README.md) and of Antigravity's own agent | No: they work with their own tools |

Both model providers hand Pi's tools to the model as MCP tools and give its calls back to Pi, which draws them as any other. Their code was run on this tool without a model:

- Claude Code's drops `null` from a comparison's cells, so the tool also takes an empty text as missing.
- Antigravity's passes everything on unchanged. Whether Antigravity takes values that may be a number, a text or `null` is what a live try has to show.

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

`shots` takes pictures of every drawing on a throwaway Pi, in light, dark and high contrast, on a desktop and a phone, and fails if something doesn't fit. `--beside` loads one more plugin, such as a look.

```text
worker.ts        the tool; its description is the agents' whole rule of when to draw
visual.ts        reads what the agent gave, for the page and for the tool's answer
copy.ts          a drawing's data as rows, for "Copy data"
geometry.ts      scales, labels and a flow's lanes
visual-card.tsx  a drawing in the transcript; chart-view, flow-view and table-view draw each kind
arrival.ts       why it moves only once
plugin.ts        the plugin's name and the tool's: renaming the tool loses the drawings already made
```

## License

[MIT](LICENSE). It began as Visuals from [rstack-pi-roam-plugins](https://github.com/ram4-dev/rstack-pi-roam-plugins), by Ramiro Carnicer Souble.
