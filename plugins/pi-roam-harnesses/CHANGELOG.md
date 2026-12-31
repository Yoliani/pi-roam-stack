# Changelog

## [0.10.1]

- The row under the message box keeps to its one or two tidy lines wherever the box is narrow, also beside a sidebar or an open tab on a tablet or a small window.
- In the narrowest message box, such as on a phone of 320 px or with larger text, a harness shows by its logo alone, so the row takes two lines, not three.
- On New the row with Pi and the harnesses stands still when you pick one. It jumped for a moment, so a quick second press could miss.

## [0.10.0] - 2026-12-29

- **A harness's own subagents show as Pi's do.** When Claude Code, Codex, OpenCode, Devin or Antigravity splits its work by itself, a chip beside Pi's Subagents says how many work, its list has each with its state, and a press opens one with what it was asked, did, changed and said, live and still there after a reload. The chat has a card for each it starts.
- They are read, not written to: the harness leads them. Claude Code's and Codex's can be stopped one by one; Stop in the chat stops those with it.
- **Before, their steps stood among the harness's own in the chat.** Now they stand in their own.
- A question of one says in the chat and in the Inbox who asks: "Review the cart: npm test".
- **One never does more without asking than the chat may:** a subagent of Claude Code that says it works in a looser mode is ended, with its harness where it can't be stopped alone. Those that work on after the harness's turn are ended too, and the chat's turn with them, once you let the chat do less. None of them can use the tools a harness starts others with.
- **The answer comes when a harness's own subagents work on after its turn.** Claude Code and OpenCode often start one in the background and end with "I'll report when it finishes". The chat now stays at work until they do, for a quarter of an hour after that turn at most, and what they say then stands in the same answer. Before, it was never shown.
- In that time a question of such a subagent reaches you, what you write reaches the harness at once, and Stop ends all of it.
- How much each harness tells differs: see the README.
- **Every harness can lead now.** OpenCode, Antigravity and Devin start others too, as Claude Code and Codex do: harnesses and Pi's agents, with the same checks. They get the tools over HTTP on this machine, with a new random key for each process, and Pi does only what the chat's own agent was seen to call. From a script of OpenCode's it does eight calls at most, and none while a subagent of OpenCode's works. In a chat on another machine these three don't lead.
- **Name a harness or a model with @** to say who should do the work. Pi's agent and a harness that leads can start it from that alone, without looking through a list. A harness may also be called by its name, such as "Claude Code".
- Pi's agent sees at a glance that harnesses can be its subagents.
- A report that comes while OpenCode, Antigravity or Devin works no longer cuts its turn: it gets it when the turn is over. What you write still reaches it at the next step.
- **Fixed: a report could get lost.** When Codex refused one in the middle of its turn, or one came just as a turn ended, the harness never heard it.
- **After a restart of Pi, a harness that leads is told when an agent of its own is done and its report is on the way.** Before, it heard "idle", as of one that has nothing to do.
- **A press on Allow or Deny, or in a form with questions, counts only once it has stood still for a moment.** A chat moves shortly after it opens, more so on a phone, and a press aimed at one answer could have landed on the other.
- What is stored got new parts and none changed, so your chats and settings stay as they are.
- **A harness that is slow to list its models is asked once more,** with twice the time. Before, one slow start on a busy machine hid its models for ten minutes.
- **Tried with the real ones** on 2026-12-29, all on Bypass. Leading: OpenCode, Antigravity and Devin each started Codex and then Claude Code, heard both and told what they said. Subagents of their own, one each: all five showed, and each harness's answer came. Antigravity tells only that it starts one, so that one has a name, a task and a state, and no steps.
- OpenCode's answer came after its own turn, as described above. Claude Code's came within its turn that time, so its late answer was tried with a stand-in only, as were questions, stopping and restarts.
- Antigravity keeps the key of its connection in its own file of the conversation, which only your account can read. The key ends with the process: see the README.

## [0.9.1] - 2026-12-28

- **A harness that leads starts Pi's own agents too.** Claude Code or Codex can put an agent of Pi's on any model of Pi's that the chat may use, write to it, read and stop it, and hears its report. Ask it, such as "let a Pi agent on … look at the logs".
- **Such an agent has Pi's tools and doesn't ask before it acts, in every permission of the chat, also Plan only and Ask first.** It can do more than run commands in a folder: whatever this session's agents may, such as use other machines and connected services. The permission of a chat says what the harness itself may do; the button's list says so.
- Harnesses it starts are as before: at most what their chat may, and in its folder unless that is on Bypass.
- It leads only those of Pi's agents it started from this chat, not one that Pi's agent or a person started.
- Its list of models has both, each of Pi's with its provider, so the same model at two providers is told apart.
- **Harnesses may start other agents** in the settings switches both off.
- The harness is told that these tools change things. By its own rules it may ask you before it uses them; you answer, as always.
- Tried with the real Claude Code and Codex on Bypass: each started one agent of Pi's, which wrote a file, and nobody was asked. The rest was tried with a stand-in.

## [0.9.0] - 2026-12-28

- **A harness can lead.** In a chat on Claude Code or Codex, the harness starts other harnesses beside it, writes to them, stops them and hears each one's report, as Pi's agent does. Ask it, such as "let Codex run the tests and Claude Code review this".
- They show in the chat as any subagent, each with its own model, effort, speed and folder.
- **They may do no more than the chat they were started from,** and start nobody themselves. In a chat that isn't on Bypass they stay in its folder.
- **A git worktree and a branch of its own** for one that is to have it, and for one that would work where another already does. Its report names both. Nothing is merged or removed by itself.
- After a restart of Pi the harness is told which of its agents are there, so none starts twice.
- **Harnesses may start others** in the settings switches it off. It is on by default.
- OpenCode, Antigravity and Devin can be started this way, but don't lead yet.
- Your settings, chats and choices stay as they are. What is stored got a new version, so going back to 0.8.0 afterwards isn't possible without a backup.
- Tried with a stand-in only. Of the real Claude Code and Codex, just that their adapters offer the connection it needs.

## [0.8.0] - 2026-12-28

- **New chats with a harness ask nothing (Bypass).** The harness changes files and runs any command, also outside its folder, and text it reads, such as a web page or an issue, can lead it to do so. This replaces "asks first" as what new chats and new subagents start with, also when an agent starts them, so agents can start Antigravity and Devin too. Chats you have go on asking, and what an Admin had set stays.
- **A button beside the model says what the harness may do without asking,** with a warning sign for Bypass, and changes it in one press: Plan only, Ask first, Accept edits, Auto or Bypass, each where the harness has such a mode of its own. Only people change it, and a subagent never gets more than its parent chat.
- If a harness refuses Bypass, it asks first and the chat says so.
- **No limit on how many work at once.** A number other than three that somebody had set stays; three was what it was by itself.
- **"1 waits for you"** in the chat whose subagent waits for an answer, and its agent is told once.
- A subagent with a `schema` is refused before it starts, not after it did the whole task.
- **Devin offers the models your plan has,** as far as its list tells, and any harness only those a session offered. A pick that is refused names them.
- **Choose a harness's model, effort and speed before its first use,** on New, in a chat and for subagents. Before, the models came only once the harness had worked on this Pi, a model's effort only once that model had, and there was no speed.
- **The lists are the harnesses' own,** read by commands that send no prompt and open no session: when Pi starts, when you look at a harness, with **Look again**, and with **Refresh models** in the settings. One that fails keeps the last good one.
- **Fast** beside the effort, for Claude Code, Codex and Devin where a model has it, with what the harness says of its use or price. It is off at first. Agents write it as `codex/<model>+fast`.
- **Antigravity's and Devin's models are listed once each,** with their efforts and speeds beside them, not once for every combination.
- **What runs is read back:** the line below the message box says which model "Its default model" is, and when a harness works at another effort or speed than you chose.
- A model starts with the effort its maker gives it, where the harness tells that, else with a middle one.
- An own model chosen by an agent with `thinking: "off"` now works at its lowest effort, as Pi's picker always showed it; before, at the harness's own.
- Your settings, chats and choices stay as they are. What is stored got a new version, so going back to 0.7.0 afterwards isn't possible without a backup.
- Tried with the real programs: their lists, and one short question each on a chosen model and effort. The permissions, Bypass among them, were tried with a stand-in only.

## [0.7.0] - 2026-12-28

- **Devin beside the others**, over the Devin CLI's own ACP server: on New, in a chat, and as a subagent once an Admin allows it, because it changes files in its folder without asking.
- It signs in by itself (`devin auth login`); Pi reads only whether it is. Its commands that sign out, lift its mode or go to its cloud aren't given from a chat.
- **Questions with fields** that Devin asks come as a form, in the chat and in the Inbox.
- Your settings, chats, open questions and the older harness conversations stay as they are; what is stored got a new version, so going back to 0.6.0 afterwards isn't possible without a backup.
- Tried with the real Devin CLI 3000.18.13: its sign-in status, its start and one short message with its answer. Its steps, questions, forms, pictures, other models and going on after a restart were tried with a stand-in only.

## [0.6.0] - 2026-12-27

- **A harness's own models and effort in Pi's model picker**, on New and in a chat, and for subagents (`codex/<model>`). They are listed once the harness worked on this Pi: none is started just to be asked. The choices you have keep the harness's default model.
- **Pictures** in a message reach the harness, as files did before.
- **Its own commands under `/`**, once it started in the chat.
- **Its context and its cost** are in Pi's figures under the message box. The cost is what the harness says, at list price, also where your plan covers it.
- **A line under the message box** with its mode, how much of your plan's limits is used, and its plan, where the harness tells them.
- **A message while it works** goes into its turn with Claude Code, Codex and OpenCode. Antigravity takes none: a message ends its turn at that step, and it goes on with it. The page says so.
- Where you choose Claude Code, it says that its Remote Control may show the chat in your Claude account.
- Fixed: what another agent or a plugin wrote into a chat, such as a captain you tagged there, reached the harness as if you had written it. It now says who wrote it.
- Fixed: an update or stop of Pi while an older harness conversation was writing could cause an error on the server.

## [0.5.0] - 2026-12-27

- **New lets you choose who works on it:** Pi, Claude Code, Codex, OpenCode or Antigravity, with their logos, right under the message box. One that isn't installed or signed in says what to do.
- **The button in a session's composer goes on with a harness, or back with Pi, in the same chat.** It says first what the other one is told and what it can't do. Before, it opened a separate conversation beside the chat. Those you have stay as they are, and **+** still makes one.
- Pi's model picker and **Change model…** in a composer list Pi's models only. Forms, such as session defaults, still list the harnesses too.
- Fixed: a harness you came back to wasn't told what another harness had said in between.

## [0.4.0] - 2026-12-27

- **Harnesses as subagents.** Pi's agent starts Claude Code, Codex and OpenCode with its own subagent tools, several at once. They work beside it, report by themselves, take messages, stop, and go on after a restart of Pi.
- **Harnesses as a session's model.** Choose one wherever you choose a model. The session is one of Pi's, with its transcript, Stop, search and unread marks.
- **They ask first.** Each starts in the mode that asks before it changes files or runs commands, OpenCode too. Questions stand under the step and in the Inbox, for people alone and for this one time. An Admin can change how a harness starts in its settings.
- Antigravity asks before commands only, and changes files at once. So no agent can start it unless an Admin allows it, and the picker says what it does.
- At most three work at once in a session, which you can change. The others wait and say so.
- Each step shows its command, its changes and its output. A "no" is told as one.
- Plain words when a harness isn't installed or signed in, or its plan is used up. A turn that failed is never repeated by itself.
- A harness never becomes the model of new sessions by itself.
- In Spanish too.
- Harness conversations: the output of Codex's commands and MCP calls shows. What a harness says of itself before a turn is no longer taken for its answer. One works on no longer once its session is archived. One an agent makes asks first, and an agent can't make one with OpenCode or Antigravity, which wouldn't ask there.

## [0.3.1]

- On a phone the row under the message box takes one line where it fits, else two tidy ones: a long model name is cut
  short instead of taking a line of its own, and the figures run from edge to edge.
- Why a pick was refused stands on a line of its own on a phone.

## [0.3.0]

- A turn cut off by a restart of Pi or a reload of the plugin keeps what it said until then (stored every two seconds),
  and the conversation says that it was cut. Before, only your message was left.
- A question shows the change it asks about also when the harness told it only with the call before, as Codex does for
  file edits. Before, such a question offered Allow with nothing to read.
- An edit's line shows the lines taken out and put in where the harness gives a diff, not only the file's name.
- Calls left open by a stopped or failed turn read "Stopped" instead of running on.
- A folder may be written `~/project`, also on another machine.
- A harness started through a wrapper such as `npx` leaves no process behind when it doesn't end by itself.
- Screen readers are told when the harness waits for an answer.

## [0.2.0]

- The conversation looks as Pi's own transcript does: its lines in the conversation's column, the field in the dock
  below, answers as Markdown with Copy, messages in the transcript's bubbles, thoughts and tool calls as lines that
  open their whole, a question as a card.
- Every harness's tool calls are written alike: what a call does (`read`, `edit`, `execute`…, from ACP's kind), its
  state in our words (`running`, `done`, `error`) and what it was asked. Version 2's stored calls read as they are.

## [0.1.0]

- Harness conversations over the Agent Client Protocol with Claude Code, Codex, OpenCode and Antigravity: streaming,
  approvals, models and modes, Stop, resume (or load).
- Agent tools: `make`, `prompt`, `read`, `stop`.
- The composer footer: the harness's logo, model, effort and mode.
- A harness button in a session's own composer.
- Conversations on other machines Pi reaches, in the folder the chat works in.
