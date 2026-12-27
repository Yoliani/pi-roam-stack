# Changelog

## [0.2.2]

- The agent harnesses, which can be a session's model from Agent harnesses 0.4.0, aren't offered as **Context summary model**.

## [0.2.1]

- A call hears you at once. It no longer waits for the summary of the conversation: it starts with the latest messages and gets the summary while you talk. A slow or failed summary no longer ends the call. The same goes for a call passed to another chat.
- The latest messages now go to the voice provider word for word, unless **Context summary model** is **Off**.
- Summaries use low reasoning by default. Settings that still had the old default, high, change with it; any other choice stays.
- The call window says **Listening** only while the voice hears you, and shows notices under it.
- With Grok, Gemini and dictation, a page opened before the plugin was installed failed with "Not allowed by CSP". It now says that the page must be reloaded, with a button.

## [0.2.0]

- Connect a provider in Settings, Live Voice: it shows which sign-in calls and dictation need and whether it is there, and signs you in with Pi's own form.
- A call or dictation that fails for want of a sign-in has a button that opens those settings.

## [0.1.0]

- Talk to Pi, or dictate into the message box, with OpenAI, Grok or Gemini.
- A call hangs up after 10 minutes without anyone speaking, with a warning before; change the time or turn it off.
- The call window shows how long the call has lasted.
