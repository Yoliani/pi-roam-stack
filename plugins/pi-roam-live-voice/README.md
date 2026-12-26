# Pi Roam Live Voice

Talk to Pi, or dictate into the message box, with OpenAI, Grok or Gemini. A forgotten call hangs up by itself, so it stops costing money.

A port of Igor Warzocha's Live Voice for Pi Roam, from [howaboua-agent-stuff](https://github.com/IgorWarzocha/howaboua-agent-stuff) (MIT, see [LICENSE](LICENSE)).

## Set it up

Reload every open page once after installing: an older one may not run the plugin's audio code, which Grok, Gemini and all dictation need. Open Roam over HTTPS or on localhost, and allow the microphone when your browser asks. **Settings → Live Voice** has the provider, the voice, the voice's instructions and the rest. The voice calls itself Pi Roam Live Voice; its instructions are where to change that. A change counts from the next call or dictation, for everyone using those settings.

| Provider | Calls | Dictation |
| --- | --- | --- |
| OpenAI | Codex Live with your Codex login; GPT Live and Realtime with an OpenAI API key, billed apart | Your Codex login, also when calls use a key |
| Grok | xAI login or API key | The same |
| Gemini | Google AI Studio API key | The same |

### Connect a provider

Under **Provider**, the settings show each sign-in it needs and whether it is connected. If not, sign in right there: **Sign in to OpenAI Codex**, or **Add an API key for xAI**. It is Pi's own sign-in and makes the same model provider as **New here → Model provider** in a place's Settings, where you can also add it. Sign in at Global and every session can use it, for its models too. A connected one opens its own settings.

- For Grok, set **Pi xAI access** first: OAuth for SuperGrok or X Premium, or an API key.
- For Codex, take **OpenAI Codex**. Pi's **OpenAI** provider with **Sign in with ChatGPT** is another login, and voice does not take it.
- Settings that come from above are read only in a session. Sign in where they live.
- A call or dictation that fails for want of a sign-in has a button that opens these settings.

The session's agent must be allowed to use the provider. It must be one of Pi's own, without a custom address: another plugin's Codex or Grok provider is refused.

## Calls

- **Start** with the waveform beside Send, or Ctrl+Alt+Space. The call stays with you as you move around Roam, in a small window with the chat's name, the call's time and its controls. Drag it anywhere; Chromium can also pop it out. Closing the window hangs up.
- **Ask for work** and the voice hands it to Pi as your message in the chat where the call started. If Pi is busy, it gets it at its next step. Hanging up ends the sound, not the work.
- **It hangs up by itself** after 10 minutes in which nobody spoke and Pi worked on nothing you asked for by voice. Half a minute before, the voice and the window say so: speak, or press **Stay on the call**. Set 1 to 240 minutes, or turn it off. A voice that keeps talking to an empty room gets twice that time at most. Noise the provider takes for speech counts as speech.
- **Listening** in the window means that the voice hears you. Until then it says Connecting.
- **Context:** a call starts at once with the latest messages, up to 4,000 characters. If there is more, a text model sums the conversation up meanwhile, which costs a request, and the voice gets it as background. After a minute, or if it fails, the call goes on without it and the window says so. During a call the voice also follows what you type, Pi's progress and its subagents. Set **Context summary model** to **Off** to send neither.
- **Moving:** ask to be passed to another session or a subagent. Your page opens it and another voice greets you, only where you may write yourself. The call's time goes on.
- **Ctrl+Alt+M** mutes. With Gemini's manual detection, unmute to speak and mute to send your turn.

What was said is kept in the conversation, for people; Pi's model reads your requests and, with OpenAI, what no request carried.

## In a captain's chat

The buttons stand in its message box too. A crew session's report is background for the voice, marked as another agent's words. What the captain answers to it is spoken.

## Dictation

Select the microphone, speak, press the check. Or hold Ctrl+Alt+D and let go; settings can make it a toggle. The text goes into the draft and is never sent for you. If a provider fails with Grok or Gemini, what was heard so far is kept.

## What goes where

- Sign-ins stay on the server. A credential goes only to its own service: a Codex login to `chatgpt.com` for calls and `api.openai.com` for dictation, an OpenAI key to `api.openai.com`, xAI's to `api.x.ai`, Google's to `generativelanguage.googleapis.com`. A provider with another address, or another plugin's provider, is refused. No redirect is followed.
- With OpenAI, a call's sound goes straight between your browser and OpenAI (WebRTC). All other sound passes through this Pi.
- The conversation's latest messages go to the voice provider as they are. All of it goes to the summary model, and the summary to the voice provider. Off sends none of this.

## Limits

- Never tried with a real provider by its tests: they talk to a stand-in on this machine.
- One call or dictation a person in each session. In one browser page there is one call in all; two pages can hold calls in two sessions.
- Errors that come from a provider or the worker are in English.
- **Connected** means signed in and allowed for the agents there. It does not try the provider, and a provider with a custom address shows as connected though a call refuses it.
- GPT Live and Codex Live report no token counts and take no voice tools. Costs are not counted, only tokens.
- Only OpenAI's connections go through a proxy named in the environment.
- A page that stops answering loses its call after 90 seconds.
- Without the Ask plugin, each session's worker logs once that `yoliani.ask.realtime-voice-prompt` is not there. That is harmless: with it, the voice says when Pi waits for you.

## Voice tools

A plugin can give the voice functions it runs itself, for Realtime, Grok and Gemini. Contribute on the session's worker:

```ts
import { VoiceTools, voiceTool } from "edgardo-live-voice/contract";

contribute(host, myPlugin.id("voice-tools"), (part) => {
	part.contribute(VoiceTools, [
		voiceTool({
			name: "clock",
			description: "The time in a zone, such as Europe/London",
			parameters: obj({ zone: str() }),
			execute: ({ zone }) => new Date().toLocaleTimeString("en-GB", { timeZone: zone }),
		}),
	]);
});
```

## Develop

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (Node 26.15.1 or newer).

```text
contract.ts      settings, the channel between page and worker, transcript entries
server.ts        keeps the settings; serves the page's audio code
sign-in.ts       which sign-ins the settings need, and how one stands
worker.ts        a call from start to end; auth.ts (their credentials), channel.ts (its life), idle.ts (the hang-up), conceal.ts
conversation.ts  tasks for Pi and their answers, the record; progress.ts, summary.ts, transfer.ts, tools.ts, ask-prompts.ts
openai.ts, grok.ts, gemini.ts, dictation/   one provider each, on shared/ (their protocols)
web.tsx, ui/     the buttons and the call window; media.ts, media/ (microphone and playback); settings/; messages.ts
```
