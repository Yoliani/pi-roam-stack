# Changelog

## [0.3.0]

- **Copy data**, at a drawing's top: its values as rows, to paste into a spreadsheet or a document.
- A text that lost its end behind a long run of spaces ends in "…", and the agent hears of it.
- Zero never shows as "-0".
- A flow's step with more than 12 ways out shows as a table instead of filling the chat.
- "All values" is easier to press with a finger.

## [0.2.0]

- **Changed: web addresses show whole.** Until now their `https://` was removed, which also emptied or changed texts such as `http://` or `postgres://db`. They are still only text: nothing in a drawing can be pressed to open an address. Drawings already made show theirs whole too.
- Different values never read the same: 99.995% and 99.999% no longer both show as 100%.
- A line's values open as a table with "All values", by touch and keyboard too.
- A comparison of four options is stacked at any width, and in a narrow chat screen readers get every option's name.
- `$`, `€`, `£` and `¥` stand before their number.
- A chart with one series shows that series' name.
- A flow that can't be drawn shows its steps under headings, with their notes.
- The step reads "Drawing…" until the drawing is there.
- Drawings show in a high-contrast mode with forced colours.
- The agent hears where the fault is when data can't be drawn, and may correct a slip with one more call. The table of the first call stays. It also hears when a text was cut or its recommended option doesn't exist.

## [0.1.0]

- Agents draw a small visual in the chat when seeing beats reading: bars, lines, flows that branch or loop back, and comparisons of up to four options.
- Data that can't be drawn honestly shows as a table, with the reason.
- Every chart has a summary and its data as a table for screen readers.
