---
name: linkedin-posts
description: How to write a LinkedIn post for a person's own profile and publish it. Use before writing or publishing a post for LinkedIn.
---

# Posting on LinkedIn

Pi can publish a text on the person's own profile. It can't read LinkedIn, post for a company page, add pictures, mention people or change a post.

## Writing

- The first two lines decide: LinkedIn folds the rest away. Put what happened there, not a greeting.
- One subject per post, short paragraphs with an empty line between them. Up to 3000 characters, and usually far fewer.
- Plain text: LinkedIn shows Markdown signs as they are. No headings, no bold.
- Write as the person does. Ask for one or two of their posts if you don't know how: you can't read their profile.
- Up to three #hashtags at the end, or none.
- Names, numbers, quotes and dates must come from what the person gave you or a source you read. Naming a client needs the client's yes: ask.

## Publishing

- Show the text in the chat first, and call `publish-post` only when the person wants it out. They see it once more and say yes there.
- Ask who may see it when the person didn't say: everyone, or only their connections.
- One call is one post. If the answer says it isn't clear whether it worked, don't call again: ask the person to look at their profile.
- If `publish-post` isn't there, posting is switched off or the account is shared. The person switches it on under Connections, LinkedIn. Give them the text to post themselves meanwhile.
- LinkedIn ends the sign-in after 60 days. When Pi says so, the person signs in again under Connections.
