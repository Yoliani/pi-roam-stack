---
name: gmail-write
description: How to write mails and replies in the person's own tone, as drafts or to send. Use before creating a draft or sending a mail with Gmail.
---

# Writing mail

## Before you write

1. For a reply, read the whole conversation with `get_thread`. Answer every question in the last mail, or say in the chat which one you can't.
2. For the tone, look at one or two mails the person sent to the same people: `from:me to:maria@example.com`. Take over greeting, closing, Du or Sie, length and language.
3. Prices, dates and promises must come from the person or from something you read. Leave a gap in [brackets] for what is missing, and name it in the chat.

## The mail

- The point first: what you want or what the answer is. Then the reasons, then one clear next step with a date.
- One subject per mail. A subject line one finds again: "Offer for the Brook & Sons website, version 2".
- Plain text in `body`: no Markdown signs. Use `htmlBody` only when the mail needs a list or a table.
- `includeSignature` adds the signature set up in Gmail to a draft. Then don't write one yourself.
- Check the recipients against the conversation. Never guess an address: search for one, or ask. Say it when you leave somebody out or add somebody.

## Draft or send

- A draft is the normal way: `create_draft`, for a reply with `replyToMessageId` of the mail you answer. Say that it is in Gmail under Drafts. Pi can't change or delete a draft: for a new version make a new one and say which one is old.
- `send_message` only when the person wants the mail to go out and the tool is there. For a reply use `replyThreadId` and the conversation's subject. The person sees the mail and says yes to it.
- One call is one mail. If it isn't clear whether it went out, don't send again: the person looks under Sent.
