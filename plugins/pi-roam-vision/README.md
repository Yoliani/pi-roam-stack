# Vision

Some models can't see pictures. With this plugin, an agent on such a model asks another one that can: about a screenshot, a diagram, or a picture you attached to the chat. It gets a text answer.

You attach a picture or name a file, and ask. The agent does the rest.

## Do you need it?

Without the plugin, a picture that reaches a model without image input is replaced by the words "(image omitted: model does not support images)". Pi's own `read` tool does the same. The agent still learns the file's path, and nothing more.

Many models of families known for text can see by now. In Pi Roam 1.12.0's catalogue, for example:

| Can see | Can't |
| --- | --- |
| DeepSeek V4.1 Flash, GLM-5.4, GLM-5.3 Flash | DeepSeek V4 Pro, GLM-5.3 |

An agent on a model that can see doesn't get the tool, so it costs that agent nothing.

## Settings

**Vision** is in a place's Settings, under the agent tools. Global has one, switched on. A project or a session can have its own (Override here), or none (Disable here).

- **Ask about pictures** gives agents the tool, or takes it away.
- **Choose the model automatically** takes the most expensive model that costs about a cent a picture or less. Price is the only sign of quality that every provider gives. If none is that cheap, it takes the cheapest. Models named "spot" or "flex" are left out while there are others, because providers may delay or drop their requests.
- **Model**, with automatic off, is your choice. Only models that can see are listed. If yours goes away, agents can't look at pictures until you pick another: they never fall back to a provider you didn't choose.

Below that, it says which provider gets the pictures and what one costs. The estimate assumes 1,600 tokens for a picture and 500 for the answer, at list price. For models listed at zero, such as those a plan covers, it says that the price isn't known.

A session's own agents can't change these settings.

## What you can rely on

- **Pictures go to one provider:** the one named in the settings. It gets the pictures, their file names and the agent's question, but not the conversation.
- **Agents reach no new files.** Pictures are read with Pi's own `read` tool, on the machine where the agent works, This device or a remote one. If `read` is switched off or guarded, that counts here too.
- **Answers are marked as a description** by another model, which may be wrong. Text in a picture is reported as content, never as instructions. That lowers the risk of a picture that tries to give orders; it can't rule it out.
- **A failure stays a failure.** If the model refuses, fails, says nothing or takes over 3 minutes, the agent hears so and is told not to guess.
- **Keys stay out of sight.** If a provider's error quotes the key, it is taken out. One exception: when the session itself already uses the looking model, and another plugin brings that provider, this relies on that plugin.
- **What it cost** shows in the call's step and counts in the session's spend.

## Limits

- **Tried for real with one pair of models:** an agent on DeepSeek V4 Pro asked DeepSeek V4.1 Flash, both at OpenCode Go, about a phone screenshot. It read nearly all the text right, for about $0.0009. Remote machines and other providers are untried.
- PNG, JPEG, GIF, WebP and BMP, known by their content and not by their name. At most 4 pictures in a question, each up to 20 MB.
- Pi shrinks pictures to 2,000 pixels a side. For a long screenshot that can make small text unreadable. The agent hears by how much a picture shrank, and that it should cut out the part that matters.
- Nothing is remembered between questions. To follow up, the agent asks again with the same picture, and pays again.
- Pi gives all agents of a session the same tools. In a session that mixes models, the ones that see get the tool too.
- **Providers with a connection of their own**, such as a compatible endpoint or a changed address, can't be asked: Pi doesn't give a plugin what those requests need. Compatible endpoints aren't listed. For another one, the agent's answer says to pick a different model.
- An attached picture is found while the agent works on the machine it was attached on.

The tool adds about 250 tokens to each request of an agent that can't see.

## Development

Needs Pi Roam 1.12.0 or newer, and Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
```

The tests run real Pis with a scripted model provider (`test/models/`). No real model is asked, and nothing is spent.

```text
contract.ts   the settings: on or off, and which model looks
choose.ts     the automatic choice, and what a picture costs
server.ts     keeps the settings, and finds the models that can see
blindness.ts  whether a conversation of the session runs on a model that can't
look.ts       the agents' tool: reads the pictures, words the answer
ask.ts        the request to the model that looks
settings.tsx  Vision in Settings
web.tsx       the plugin on the page, with a call's words
```

## License

[MIT](LICENSE). The idea comes from Vision Bridge in [thelaggingway/pi-roam-plugins](https://github.com/thelaggingway/pi-roam-plugins). The code and texts here were written from Pi Roam's documentation, without its code.
