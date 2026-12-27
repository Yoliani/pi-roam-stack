---
name: notion-pages
description: How to search, read, create and change pages in Notion so that the result fits the workspace. Use before writing meeting notes, project pages, reports or tables to Notion, and before changing a page that is there.
---

# Pages in Notion

## Before you write

1. Search with `notion-search` for what is there already: the page people use for this, and one like the one you are going to write. A second page about the same thing helps nobody.
2. Read those pages with `notion-fetch`. Take over their order, headings, language and tone.
3. Find out where it belongs. A page goes under a page, or into a database. For a database, fetch it first: its answer names the properties it has and how to address it. Use only properties that are there, with values they allow.
4. If two places fit, ask the person. If none does, say so and suggest one. Without a parent the page ends up private, where the team doesn't find it.

## Creating pages

- The title goes into `properties.title`, not into the content as a heading.
- The content is Notion's Markdown. Fetch a page like it to see how callouts, toggles, columns and mentions are written there; don't guess tags.
- Start with what the reader needs: the result, the decision, what is open and who does it by when. Then the rest.
- Link the pages it builds on instead of repeating them.
- Several pages of one kind go out in one call, so the person sees them together and is asked once.

## Changing pages

- Fetch the page right before you change it. Others may have written in it.
- Change only the part that is meant: `update_content` with the exact old text. `replace_content` replaces everything on the page; use it only when the person wants the whole page new.
- Before you replace or leave out something others wrote, say what goes.

## Afterwards

Say in one or two sentences what is there now and what is still open. The person sees the page and its link in the chat; don't repeat its content.

## When something goes wrong

- Nothing found: try the words the team would use, then say what you searched for.
- Not allowed: the account that is connected can't see or change this page. Tell the person; don't write it somewhere else instead.
- The old text isn't found: fetch the page again. It has changed.
