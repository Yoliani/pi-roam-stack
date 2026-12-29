# Agent harnesses

Claude Code, Codex, OpenCode, Antigravity and Devin in Pi Roam, each with its own agent loop, tools, rules and sign-in: as the model of a session, or as subagents that Pi's agent starts, several at once.

- **As a session:** press **New** and pick who works on it, right under the message box: Pi, Claude Code, Codex, OpenCode, Antigravity or Devin. The session is one of Pi's: in the sidebar, with its transcript, Stop, search and Inbox. The harness does the work.
- **In a chat you have:** the logo before the model goes on with another harness, or back with Pi. It says first what that does.
- **As subagents:** ask Pi's agent, such as "let Claude Code review this and Codex run the tests". They work beside it, report by themselves, can be messaged, stopped and archived, and go on after a restart of Pi.
- **A harness can lead too:** in a chat on any of the five, it starts others itself. [How, and what it can't do](#a-harness-that-leads).
- **Each with its own model, effort and speed,** before its first use: on New, in a chat and for subagents.
- **By itself a harness asks nothing (Bypass).** It changes files and runs any command, also outside its folder. [What that means, and how to change it](#what-it-may-do-without-asking).

<img src="docs/new.png" width="820" alt="The start screen of a new session: under the message box a harness's model, its effort and its speed, whose list says that fast is twice the speed with increased usage, and a row with Pi, Claude Code, Codex, OpenCode, Antigravity and Devin, Codex picked">

<img src="docs/subagents.png" width="820" alt="A chat in which Pi's agent started three harnesses as subagents: one has reported, two are at work">

| Harness     | Runs                                           | Sign in with          | Counts against              |
| ----------- | ---------------------------------------------- | --------------------- | --------------------------- |
| Claude Code | `npx -y @agentclientprotocol/claude-agent-acp` | `claude auth login`   | your Claude plan            |
| Codex       | `npx -y @agentclientprotocol/codex-acp`        | `codex login`         | your ChatGPT plan or key    |
| OpenCode    | `opencode acp`                                 | `opencode auth login` | the providers you set there |
| Antigravity | `agy acp`                                      | `agy login`           | your Google plan            |
| Devin       | `devin acp --process-model in-process`         | `devin auth login`    | your Devin plan             |

They speak the [Agent Client Protocol](https://agentclientprotocol.com). Claude Code and Codex do so through the official adapters, pinned to a version (`harnesses.ts`); `npx` fetches each once. Pi Roam never reads, copies or stores a harness's credentials.

## Requirements

- macOS or Linux, on the machine the session works on.
- The harness installed there, signed in, and on the `PATH`. For Claude Code and Codex also Node's `npx`.
- A model of another provider in Global. Until this Pi has had one, the harnesses aren't offered, so that none becomes the model of new sessions by itself.

To run another command, set `PI_HARNESS_CLAUDE_CODE_COMMAND`, `PI_HARNESS_CODEX_COMMAND`, `PI_HARNESS_OPENCODE_COMMAND`, `PI_HARNESS_ANTIGRAVITY_COMMAND` or `PI_HARNESS_DEVIN_COMMAND` where Pi runs (a command line, split at spaces).

## Choose who works

- **On New** a harness that isn't installed or signed in is dimmed. Pick it to read what to do; **Look again** asks the machine anew. Pi asks each machine with the harnesses' own commands (`claude auth status`, `codex login status`, `agy models`, `devin auth status`) and reads only whether they succeed. OpenCode works without a sign-in too, so only whether it is installed is told.
- Pi doesn't tell a plugin which machine you picked on New. So the row goes by the machine the project usually works on, and names every other one where the harness isn't ready.
- The message box still says "Message Pi…" with a harness picked, on New and in a chat: a plugin can't change those words without getting in the way of others that do.
- **In a chat**, a switch counts from your next message, and not while an answer is being written.
  - **To a harness:** it is told the messages and answers so far, not what tools gave. That text goes to its company. Pi's skills, checklist and other plugins aren't there, and of subagents only [harnesses](#a-harness-that-leads).
  - **To Pi:** it reads the whole chat, also what the harness said and did.
  - **Back to a harness:** it still knows its part and is told what was said meanwhile, also by another harness.
- A subagent keeps the one it was started with.
- **Change model…** in the command menu offers Pi's models, or while a harness works, its own.
- **Beside another plugin with a model picker of its own**, that picker shows where Pi is chosen, on New and in a chat, and the row works. Pi then reports in the browser's console that two plugins replace the picker; nothing is broken. Pi goes by the folders' names: where the other plugin's comes before this one's, the row isn't there and the harnesses stand among the models.

## Model, effort and speed

Pick the harness, then its model, then its effort, then how fast it answers, each only where that harness and model offer it. "Its default model" leaves all three to the harness, and the line below the message box says which that is.

| Harness | Where its list comes from | Effort | Speed |
| --- | --- | --- | --- |
| Claude Code | what `claude` answers when a program opens it (`initialize`), without settings, hooks, MCP servers or a stored session | per model | fast, where the model has it; it needs extra usage turned on in your Claude account |
| Codex | `codex debug models` | per model, and the one it starts with | fast, with what Codex says of its use |
| OpenCode | `opencode api model.list` where its service runs already, else `opencode models --standalone` | per model with the service; else once the model worked here | not offered: some models are listed a second time as fast ones |
| Antigravity | `agy models` | part of its ids | not offered |
| Devin | `devin models list` | part of its ids | fast, priority or ultrafast, with the price beside the normal one |

- **No prompt is sent and no session is opened for a list.** What else a command prints, such as Claude Code's account, isn't kept.
- **When:** once when Pi starts, for the machine it runs on, and when somebody looks at a harness on New or in a chat, on the machines used there. A list serves half a day. **Look again** on New and **Refresh models** in the settings read them at once. New says how old a list is.
- **A list that fails** keeps the last good one, New says so, and the harness starts all the same. One that takes longer than 30 seconds, as on a busy machine, is asked once more with twice the time. After that it is asked by itself again in ten minutes; **Look again** does so at once.
- **What a harness tells while it works counts more than its list.** A model its list has and its session doesn't offer isn't listed for that machine any more. One that was at work stays for a month, as your machines may have different ones. A pick that is refused names the models there are.
- **What runs is read back.** If the harness works with another model, effort or speed than you chose, the line below the message box says so, with its reason where it gives one, and so does the start of the answer, for an agent that started it.
- **Fast is off at first,** and again when you choose another model. It often uses more of your plan: what the harness says of that stands under it.
- **Where effort and speed are part of a model's id** (Antigravity, Devin), its variants are one model here, and the exact id that is listed is what runs. A combination that isn't listed isn't offered.
- **Agents** find the same in Pi's list of models: `codex/<model>` with `thinking` for its effort, and `codex/<model>+fast` for its speed. In forms, such as session defaults, a speed is a row of its own, as Pi's choice of a model has no place for one.
- **Not offered:** efforts Pi has no name for, such as Codex's `ultra` and `persistent`, and Claude Code's ultracode. The effort you set in Codex's own configuration isn't in its list, so a model starts with its maker's.
- With `PI_HARNESS_…_COMMAND` set, no list is read, unless `PI_HARNESS_…_LIST_COMMAND` (such as `PI_HARNESS_CODEX_LIST_COMMAND`) names a shell command that prints one as the harness does. The models are then learned as it works.

<img src="docs/speed.png" width="820" alt="A chat on Codex with a model, its effort and fast chosen; the line below the message box says that it works at normal speed, and why">

## In a chat with a harness

<img src="docs/session.png" width="820" alt="A chat on Claude Code: its commands under the slash, its model, context and cost under the message box, and a line with its mode, its limits and its plan">

Everything here is what the harness tells. What it doesn't tell isn't shown.

| | Claude Code | Codex | OpenCode | Antigravity | Devin |
| --- | --- | --- | --- | --- | --- |
| A message while it works | goes into its turn | goes into its turn | goes into its turn | ends its turn after the step, then it goes on with your message | as Antigravity |
| Limits of your plan | yes | yes | not told | not told | not told |
| Cost | yes | not told | yes | not told | not told |

- **Context and cost** are Pi's own figures under the message box. The cost is at list price, also where your plan covers it.
- **`/`** lists the harness's own commands once it started in the chat. `/compact` is Pi's and does nothing here: a harness makes room by itself.
- **Pictures and files:** a picture goes to the harness as a picture, a file as its text and path. If its model takes no pictures, it says so.
- **The line below the message box** has which model it works with where you left that to it, the two fullest limits, and its plan with what is done.

## Devin

The [Devin CLI](https://docs.devin.ai/cli), over its own ACP server (`devin acp`). Install it with `brew install --cask devin-cli` or its installer, then run `devin auth login`. Pi looks on your `PATH`, in Homebrew's folders and in `~/.local/bin`; a `devin` inside a desktop app isn't taken.

- **It has no mode that asks before it changes files in its folder** (3000.18.13): Ask first is its Code mode, which asks before commands and web requests, by Devin's documentation.
- **Its mode is chosen with the button**, not with its commands `/smart` and `/bypass`, nor by an answer to one of its questions. `/plan`, `/ask` and `/code` work, and a mode that does less stays until you leave it.
- **Its list names every model Devin knows, not those of your plan.** On a free plan the two that a session offered were the only ones listed with a cost tier and the size of their context, so where the list has such models, only those are offered. That isn't documented. Where it has none, New says that your plan may lack some; once a session told which it has, only those are listed.
- **Not given to it from here:** `/login`, `/logout`, and what sends work to its cloud (`/share`, `/handoff`, `/cloud-setup`, `/upload-secrets`). Its sign-in stays its own: only whether `devin auth status` says you are signed in is read. Devin Cloud isn't used.
- **Its questions with fields** come as a form in the chat and in the Inbox. Only people answer.
- **Each of its models says whether it takes pictures.** Effort and speed are part of a model's id; [they are chosen apart here](#model-effort-and-speed). `/fast` is its own command.
- **It loads your Devin settings, and those of other tools it imports**, such as Claude Code's skills and hooks, and starts your MCP servers each time. Such a server may start a program that stays when Devin ends, as in a terminal.
- It is started so that its agent runs in that one program: by itself it may start a background daemon that would stay.

Tried with the real one (3000.18.13) on 2026-12-28: its sign-in status, its start with a new session, and one short message with its answer, its context's use and its models; and one shell command [on Bypass](#what-it-may-do-without-asking). Tried with a stand-in only: its other steps, its questions, forms, stopping it, a message while it works, pictures, another model, its commands, and going on after a restart.

## What it may do without asking

A button beside the model says it, on New and in every chat with a harness, and changes it in one press.

<img src="docs/permission.png" width="820" alt="The start screen with Claude Code picked: beside its model a warning sign and the word Bypass, and its list with Plan only, Ask first, Accept edits, Auto and Bypass, each with what it does; under it, that a Pi agent it starts does not ask first">

**Bypass is what new chats and new subagents start with. Read this before you use it:**

- The harness changes and deletes files and runs any command **without a question, also outside its folder**, with your rights on that machine, and on the internet.
- **What it reads can lead it to do so.** A web page, an issue, a file of somebody else or the output of a tool may hold text that tells it to do something else than you asked, and nobody is asked in between.
- It is the same for a harness that an agent starts, so agents can start Antigravity and Devin too.
- Rules in the harness's own settings still count, such as what is denied there.

| Harness | Plan only | Ask first | Accept edits | Auto | Bypass |
| --- | --- | --- | --- | --- | --- |
| Claude Code | `plan` | `default` | `acceptEdits` | `auto` | `bypassPermissions` |
| Codex | – | `read-only` | `workspace-write` | `agent` | `agent-full-access`: no sandbox |
| OpenCode | – | rules for that one start | – | – | none of our rules: by itself it asks nothing |
| Antigravity | `plan` | `default`, only before commands | `accept-edits` | `auto` | the flag `--dangerously-skip-permissions` |
| Devin | `plan` | `accept-edits` ("Code"), only before commands | – | `smart` | `bypass` |

These are the harnesses' own modes; no question is ever answered for you. Where they come from: Claude Code's and Codex's from the code of their adapters (0.119.2 and 2.18.0), Antigravity's from `agy acp --help` and its changelog (1.6.4), Devin's from what it told over ACP (3000.18.13), OpenCode's from its help and how it behaved (2.5.1). **Each bypass was tried once with the real harness,** on 2026-12-28 with 0.9.0's engine, outside a chat: all five ran one shell command, which wrote its file, and asked nothing. The other permissions were tried with a stand-in only.

- **It says what the harness itself may do.** A Pi agent that a harness starts works with Pi's tools and doesn't ask first, whatever is chosen here: [read more](#pis-own-agents).
- **Only people change it**, those who may configure the chat. No agent, subagent or harness can: not with a tool, a command such as `/bypass`, or an answer. A harness that changes its mode by itself to one that does more is put back.
- **A change counts from your next message.** Only [subagents of its own](#its-own-subagents) that still work after a turn are ended at once when the chat may do less. One you send while it works ends that turn at its step, and it goes on with the new permission.
- **On New** it is kept for you and that harness: your next new chats start with it, until you choose again. A chat has what stood there when it was made. **In a chat** it stays with the chat, also when you go on with another harness.
- **A harness as a subagent never gets more than the chat it was started from.** Where Pi leads, the line below the message box has the button for the harnesses that chat starts; until you use it, each starts as new chats do.
- **What the harness says it has is read back.** If it refuses Bypass, as Claude Code does when it runs as root or its settings forbid it, it asks first, and the line below the message box says so. One that can't ask either isn't started. Antigravity's bypass is a flag, so it can't be read back.
- **Chats from before 0.8.0 go on asking first**, or by the harness's own settings where an Admin had chosen that, until you change them.
- **For everybody:** in the settings of the place Global, Agent harnesses, an Admin chooses what new chats and subagents start with. **At work at once** has no limit; with a number, the others wait and say so.

<img src="docs/settings.png" width="820" alt="The settings: what new chats with each harness may do without asking, how many work at once, and whether harnesses may start other agents">

### Where it asks first

A harness asks before it changes files or runs commands. By its own rules a command that only looks may run without a question. The question stands under its step in the chat and in the Inbox, and work waits until somebody answers.

<img src="docs/question.png" width="820" alt="A harness's question in the Inbox: the command it wants to run, with Allow and Deny">

- **Only people answer.** Each answer counts once: "Always allow" isn't offered, as it would change the harness's own rules for good. What can't be shown whole can only be refused.
- **A press on an answer, or in a form of Devin's, counts once it has stood still for 0.4 seconds.** A chat moves for a moment after it opens, and a press aimed at Deny must not land on Allow. A press before that does nothing: press again.
- **When a subagent waits for you**, the chat it was started from says "1 waits for you", and its agent is told once.
- **Antigravity and Devin ask before commands only, and change files in their folder at once.** So no agent can start them in a chat that asks first.
- OpenCode has no mode that asks. It gets rules for that one start, over its configuration, whose files stay as they are.

A place can switch the harnesses off for itself and what is below it, as any model provider.

## Its own subagents

A harness may split its work by itself, such as Claude Code with its Explore agents. Those are its own: not Pi's, and not the ones [it starts through Pi](#a-harness-that-leads).

<img src="docs/own.png" width="820" alt="A chat on Claude Code: beside Pi's Subagents a chip says Claude Code, 2 running, 1 failed; one is open in a tab with its task, its steps and its answer, and a line that says that Claude Code leads it, with Stop">

- **A chip beside Pi's Subagents** says how many work and how many failed. Its list has each with its state, and what it is and its model where told. One under another says under which.
- **A press opens one** in a tab: its task, thinking, steps, changes and answers, live while it works and there after a reload. The card in the chat opens it too.
- **You read it and don't write to it:** the harness leads it, so write to the harness. **Stop** is there where the harness can stop one alone. Stop in the chat stops the harness and those of its subagents it can stop one by one; the others end as the harness ends them.
- **A question of one** stands in the chat and in the Inbox, with its name before it. Only people answer.
- **It never does more unasked than the chat may.** One that says it works in a mode that does more is told to stop, and its tab says so. Only Claude Code tells that; with the others the harness's own rules hold.
- **One that can't be stopped alone, or works on ten seconds after it was told to stop,** ends with its harness: that is closed, and the tab says why. The chat goes on with your next message.
- None of them can start others through Pi. While one of Claude Code's or Codex's works, a call that doesn't say whose it is is refused too.
- **At work at once** doesn't count them: they are part of their harness's one place.
- The newest 200 of a chat are kept, and of each the newest 400 lines, with long texts cut. What one did is only sent to a page that has it open.

| | Claude Code | Codex | OpenCode | Devin | Antigravity |
| --- | --- | --- | --- | --- | --- |
| How it tells them | ACP child sessions | ACP child sessions | a notification of its own | marks on its updates | the call that starts one; also that one's calls, where it tells them |
| Name and state | yes | yes | yes | yes | the name; when one is done, it doesn't say: they count as done with the turn, or as stopped if you stop it |
| Task, thinking and words | yes | yes | not the task | yes | the task only |
| Steps and changes | yes | yes | yes | yes | 1.6.4 told none |
| Model | once it answered | yes, with its effort | no | yes | no |
| One under another | yes | yes | yes | yes | no |
| Stop one alone | yes | while it works | no | no | no |

Where this comes from: the code of the adapters for Claude Code (0.119.2) and Codex (2.18.0); OpenCode's own program (2.5.1); for Devin (3000.18.13) and Antigravity (1.6.4) their programs and how T3 Code reads them. **Tried with the real ones** on 2026-12-29, one subagent each on Bypass: those of Claude Code, Codex, OpenCode and Devin showed with their steps and as done, and Antigravity's with its name, kind and task. OpenCode's worked on after OpenCode's own turn: its answer came a second after the subagent was done, stood in the same answer, and the chat ended some twenty seconds later. Claude Code waited within its own turn that time, though it had worked on after it in an earlier run. **Tried with a stand-in only:** Claude Code's late answer and how it says that it is over, several at once, one under another, questions, stopping, and a restart meanwhile.

**When they work on after the harness ended its turn,** as Claude Code and OpenCode were seen to do by themselves for a plain request, the chat stays at work until they are done and the harness has said what came of it. That stands in the same answer.

- It is a turn like any other: the chat's permission counts, it keeps its place in **At work at once**, and **Stop** ends the harness and all of them at once.
- **If one asks something, you are asked,** in the chat and in the Inbox.
- **If you let the chat do less meanwhile, they are ended at once,** and the turn with them, which says why: they began with what it might do before.
- What you write, and what an agent it started reports, reaches the harness at once. Its subagents work on.
- They may work for a quarter of an hour after its turn at most. Then the harness is closed, and the chat says so.
- Claude Code says when its late answer is over. OpenCode doesn't, nor does Claude Code always: then the turn ends once nothing was said or done for twenty seconds. **What it says later than that is lost.**
- After a restart of Pi these subagents are gone, with what they hadn't finished. The harness is told that its turn was cut, and goes on.
- A harness whose subagents end within its own turn ends as fast as ever.

## A harness that leads

In a chat on any harness, ask it for help from others: "let Codex run the tests and Claude Code review this", or name a model with **@**. It starts them beside it and goes on, and each one's report reaches it as a message. It starts [Pi's own agents](#pis-own-agents) the same way: "let a Pi agent on … look at the logs".

<img src="docs/lead.png" width="820" alt="A chat on Codex that started two agents, reviewer and docs: each has a card, the reviewer's report has come and Codex answers it, and one harness is still at work">

| The chat is on | How it gets the tools | Where it leads |
| --- | --- | --- |
| Claude Code, Codex | over its own connection | on any machine it works on |
| OpenCode, Antigravity, Devin | [over HTTP](#over-http) | only on the machine Pi runs on |

- **You see them as any subagent:** a card for each, the list above the message box, their own chats, their questions in the Inbox. You can write to one or stop it there.
- **Each can have its own model, effort and speed,** from the same lists as Pi's, and its own folder. It may be any harness.
- **Harnesses it starts may do no more than this chat.** ([Pi's own agents](#pis-own-agents) are different.) What each may do is what new chats start with, or this chat's permission where that is less, looked up before every turn. In a chat that isn't on Bypass they work in its folder or below it. The harness can neither read nor change a permission.
- **One level:** those it started can't start others.
- **Stop ends the chat's own turn, not its agents,** as with Pi's agent. Stop each in its own chat, or ask for it.
- **At work at once** counts for them too, and by itself has no limit: each uses your plan with its company.
- **After a restart of Pi** they go on, and the harness is told which are there before it goes on itself, and of each whether it works or is done with its report on the way.
- **To switch it off:** in the settings of the place Global, Agent harnesses, **Harnesses may start other agents**, which covers Pi's own too. It counts from a chat's next message, or from the next step of a turn at work. Where a place gives its agents no code mode, harnesses don't lead either.

### Pi's own agents

**A Pi agent that a harness starts has Pi's tools and doesn't ask before it acts, in every permission of the chat:** also where that is Plan only or Ask first. The chat's permission says what the harness itself may do, not what this agent does. Read this before you ask for one:

- It can do more than run commands in a folder: **whatever this session's agents may**, such as work on other machines, use connected services and Pi's plugins. What you take from this session's agents, it doesn't have either.
- The harness is told not to use one for something you would have been asked about, and to start one only when you ask for it or the task calls for it. That is a request to it, not a lock. To rule it out, switch **Harnesses may start other agents** off.
- If the harness asks you before it uses its tools, by its own rules, that question reaches you. Nobody answers it for you.
- Changing the chat's permission later changes nothing for it. Stop it in its own chat or in the list above the message box.

It works on a model of Pi's that this chat may use, with its effort. The harness finds these beside the other harnesses, each with its provider (`pi/<end of the provider's id>/<model>`), and each start is checked against Pi's list as it is then.

- **The harness leads only those it started from this chat.** One that Pi's agent or a person started here it can neither see, write to nor stop, also when it goes on with the chat later.
- It can work in any folder this session's agents may use, and gets a worktree in every permission, also Plan only: it does change files there. A harness that only plans doesn't get one, and nobody gets one because of it.
- It starts no others, as any subagent of Pi's. Its tools are Pi's, though, so what else they can begin, such as another session, they can here too.

### Worktrees

One that is to have it, or that would work in a folder where another already does, gets a git worktree with a branch of its own, `harness/<name>`, below `~/.pi-harnesses/worktrees/`.

- It is cut from the last commit. **Changes you didn't commit aren't in it;** the harness is told how many.
- A harness's report ends with its branch and folder; a Pi agent is told to name them, and the one that started it knows them. **Nothing is merged, pushed or removed by itself:** do that with git (`git worktree remove <folder>`), or ask for it. Only one whose agent never started is taken back.
- The repository's git hooks don't run when it is made.
- Outside a git repository the two share the folder, and the harness is told. In a chat that may only plan none is made for a harness.
- The first agent shares the folder with the chat itself.

### How it is protected

- **The harness gets five tools and no other of Pi's:** `models`, `delegate`, `message`, `stop` and `children`. **Claude Code and Codex** get them over the connection they were started with (MCP over ACP), so Pi opens no port and there is no key. Their adapters pass them on to their own program through an address of their own on this machine. **OpenCode, Antigravity and Devin** don't take that, so they get them [over HTTP](#over-http).
- Each call is checked part by part: an unknown name, one field too many or a value of the wrong kind is refused, and nothing happens.
- A call that passes becomes a fixed script for Pi's own subagent tools, with the harness's values as plain texts in it. So Pi checks names, models and machines as for its own agent, and the call stands in the chat.
- It names no provider freely: a model of Pi's is looked up in the list of those this chat may use.
- Whether a harness asks before it uses one of the five is up to its own rules; a question of it reaches you as any other. It is told that `delegate`, `message` and `stop` change things and that the first two reach further than its folder.
- A harness that offers neither way gets no such tools.

#### Over HTTP

For OpenCode, Antigravity and Devin, Pi opens a small server for each process of the harness, on `127.0.0.1` and a free port. It is gone when that process ends.

- **Its key is random and new for each process.** The harness gets it over its standard input alone. Pi puts it in no argument, variable, file, log or error of its own, and takes it out of what the harness says, should that repeat it.
- **What the harness's program does with the key is up to that program.** We looked after one real run of each:
  - **Antigravity 1.6.4 keeps it,** with our address, in its own file of the conversation (`~/.gemini/antigravity-cli/conversations/`), which only your account can read. It also leaves the descriptions of our five tools in `~/.gemini/antigravity-cli/mcp/pi_agents`, without key or address.
  - Devin's log had our address and no key. Of OpenCode we found neither.
  - A key that was kept opens nothing later: it ends with the process it was made for.
- **So the key alone starts nothing.** A call is done only while the harness also tells Pi, over its own connection, that the chat's agent makes this very call: the same tool with the same values. One told call allows one, and one that is over allows none. A call marked as a subagent's doesn't count.
- **Inside a script of OpenCode's the values aren't compared:** OpenCode tells only the script, not what it calls with, so this check is weaker. One script may make eight calls, only of the tools it names and only while it runs, and none if a subagent of OpenCode's works meanwhile. After that the harness is told to call the tool directly.
- Without such a word nothing happens after five seconds. The harness is told why, to try once more directly, and then to stop and tell you.
- Pi refuses a request that comes from a web page, names another host, has a wrong key, isn't a `POST` of JSON or is longer than a megabyte.
- **Only on the machine Pi runs on.** In a chat on another machine these three don't lead.
- **If a later version of one tells its calls differently, it can't lead,** and does nothing instead.

**Tried with the real ones** on 2026-12-28, with 0.9.0: Claude Code and Codex each started one agent in a chat and got its report; and with 0.9.1, each started one agent of Pi's, which wrote a file, and asked nothing. Tried with a stand-in only, which speaks as their adapters do by their code (0.119.2 and 2.18.0): worktrees, a restart during a call, and leading in any other permission than Bypass. **OpenCode, Antigravity and Devin** led with the real ones on 2026-12-29, on Bypass: each started Codex, heard its report, then started Claude Code, heard that too and told both. No call was refused and nobody was asked. OpenCode did it from a script. Leading in another permission, and what is refused, was tried with a stand-in only.

## What it can do, and where

- It works in the folder and on the machine of its session, only while the session's agents may work there.
- It keeps its own tools, rules, hooks, MCP servers and memory. Pi's tools, skills and AGENTS.md aren't passed on, but for [the five it leads others with](#a-harness-that-leads); most harnesses read the folder's own.
- **It runs with your own settings, hooks and memory, as in a terminal.** Where Claude Code is set to turn on Remote Control at startup, it connects at each start from Pi too, so the chat may show in your Claude account. Hooks, such as a memory tool's, may save a row, and your prompt too, before the harness reads it; asking it not to save can't prevent that. A harness's own plugins load too when Pi starts it, and may renew their sign-ins or contact their services.
- A subagent gets its task alone, never the chat. When you switch a session to a harness, it is told what was said before, without what tools gave.
- What it writes goes to its own company, as in a terminal.

## Limits

- **A message you send while it works** reaches it after the step that runs. A harness that says it can takes it into its turn (Claude Code, Codex, OpenCode 2.5). Antigravity 1.6 and Devin don't: such a one ends its turn there and goes on in a new one, and the chat says so while it works.
  - It is given once and never cuts the turn. If the harness doesn't take it, it gets it when the turn is over, or with your next message if you stop the turn.
  - If the harness never says whether it took it, the chat tells you, and it isn't sent again by itself: look whether the answer covers it. Do the same if Pi restarts or the harness ends at that very moment.
  - A picture for a harness that takes none leaves out that one message; the chat says so, and the work goes on.
- **A captain** (Captains plugin) can have harnesses in its crew, but its own chat should stay on Pi: a harness has none of the tools that start and lead a crew.
- Where a model is on one of your machines only, a chat on another says so when it starts.
- Tried with the real ones on 2026-12-28 for 0.8.0: their lists, and one short question each on a model and an effort that were chosen, for Codex also at fast. Each answered, and what was chosen is what ran, by the records of Claude Code, Codex and OpenCode and by what Antigravity said of itself. Devin answered on one of the two models of a free plan; its efforts and speeds weren't tried. All that was from before there were permissions; for those see [what was tried](#what-it-may-do-without-asking), and for leading others [its part](#how-it-is-protected).
- Tried with the real ones: one short question each to Claude Code, Codex and OpenCode on 2026-12-27. A message in the middle of a turn, pictures and choosing another model were tried with a stand-in only, and Antigravity not at all then. For Devin see [its part](#devin).
- Questions with fields to fill in are asked by Devin alone; the others aren't told that they may.
- A turn cut by a restart goes on in the harness's own session, which looks first at what is done. A question from before is asked again.
- A subagent can't be held to a list of tools, nor answer in a `schema`: a harness is refused with either, before it starts.
- `/compact` does nothing: a harness makes room in its context itself.
- After you edit or branch a chat, the harness starts afresh and is told the text.
- It gives no single answers beside a chat, so Council and Live Voice don't offer it.
- **What its agents report while it works** reaches Claude Code and Codex in their turn. OpenCode, Antigravity and Devin get it when their own turn is over, so a report never cuts what they are about to start. What you write reaches them at the next step, as before.
- What a harness says after its turn isn't shown, but for what it says [once its own subagents are done](#its-own-subagents).

## Harness conversations

The older way: a conversation with a harness as a thing of its own beside a chat. Make a "Harness conversation" with **+** in a session. Model, effort and mode appear below its field once the harness first started.

- Nothing reports to the agent that started one (`make`, `prompt`, `read`, `stop` in `api("edgardo__harnesses__conversation")`), its questions show only in its view, and a restart cuts its turn. Better start a session or a subagent.
- Devin isn't offered here.
- It starts by the harness's own settings when you make it, and asks first when an agent does. An agent can't make one with OpenCode or Antigravity.
- Sending, stopping, approving and configuring need Use of its machine (Work, for agents). Only people approve and change settings.
- The last 1,000 lines are kept here. Deleting one leaves the harness's own history in place. A process ends after five idle minutes.

## The other two plugins

[Claude Code](../pi-roam-claude-code/README.md) and [Antigravity](../pi-roam-antigravity/README.md) put those companies' models in Pi's picker with **Pi's** tools and plugins. This plugin runs the harness itself.

## Add a harness

Any agent that speaks ACP over stdio: add its entry to `HARNESSES` in `harnesses.ts`, with its modes for each permission and the command that lists its models, and how that list is read to `engine/lists.ts`.

## Develop

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
CHROMIUM_BIN=<chromium> npm run shots -- [folder]
CHROMIUM_BIN=<chromium> npm run shots:models -- [folder]
CHROMIUM_BIN=<chromium> npm run shots:permission -- [folder]
CHROMIUM_BIN=<chromium> npm run shots:lead -- [folder]
CHROMIUM_BIN=<chromium> npm run shots:own -- [folder]
```

```text
harnesses.ts           the harnesses: their commands, sign-ins, plans and how they ask
acp/acp.ts             one harness process: JSON-RPC over stdio, and why it failed in plain words
acp/launch.ts          starts a harness's program, here or on another machine
acp/told.ts            what an update says of a tool call, wherever a harness puts it
engine/contract.ts     the model provider, its settings, and the question people answer
engine/server.ts       the provider's one thing, its models and settings
engine/provider.ts     answers Pi's requests: one turn of a harness, in pieces
engine/turn.ts         one conversation's harness: its session, its turn and its steps; knows nothing of Pi
engine/step.ts         the tool that shows a step, waits for it and asks people
engine/prompt.ts       what a harness is told of the conversation
engine/lead.ts         the MCP server a harness leads others with: its five tools, and every check of a call
engine/lead-http.ts    the same tools over HTTP on this machine, for a harness that takes them no other way
engine/lead-calls.ts   which call over HTTP is the chat's own agent's
engine/children.ts     what a harness that leads asks for, done through Pi's own subagent tools
engine/own-reading.ts  what each harness tells of its own subagents
engine/own-kept.ts, engine/own-doc.ts, engine/own.ts
                       them while they work, within limits; kept in the session, and told to the page
engine/own-pill.tsx, engine/own-pane.tsx
                       their chip and list beside Pi's, and the tab of one
engine/worktree.ts     the folder a started one works in, and a git worktree of its own
engine/slots.ts        how many work at once, where there is a limit
levels.ts, engine/permissions.ts, engine/permissions-server.ts, engine/permission.tsx
                       what a harness may do without asking: the levels, who may change them, and the button
engine/here.ts, engine/here-server.ts
                       which harnesses can work on a place's machines
engine/now.ts, engine/now-doc.ts, engine/reading.ts
                       what a harness tells of itself: read, kept, given to the page
engine/models.ts       a model with its efforts and speeds, and the exact id of a choice
engine/lists.ts, engine/lists-server.ts, engine/listed.ts, engine/machines.ts
                       the harnesses' own lists: read, asked on each machine, told to the page
engine/rows.ts, engine/known-old.ts
                       what is known of the models, in Pi's lists, and as older versions kept it
engine/speed.tsx       the choice of a speed
engine/now-line.tsx    the line under a chat's message box, and its commands
engine/fields-form.tsx a harness's questions with fields
engine/still.ts        lets an answer count only once it stood still
engine/find.ts         finding a program outside desktop apps
engine/start-row.tsx   the row on New, and Pi's model picker without the harnesses
harness-button.tsx     the button in a session's composer, and what a switch does
engine/page.tsx        the settings, a step's card and the question's form
contract.ts, acp/run.ts, runs.ts, store.ts, server.ts, worker.ts, conversation-*.tsx, harness-*.tsx
                       the harness conversations
test/fake-harness.mjs, test/fake-acp.mjs, test/fake-list.mjs   the stand-ins the tests run
```

The choice of model, effort and speed, and harnesses that start others, and how a harness's own subagents are read, follow the idea of [T3 Code](https://github.com/pingdotgg/t3code) (MIT); none of its code is here.

The conversation's ACP client began as the Antigravity conversation of `edgardo.antigravity`.
