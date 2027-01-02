# Captains

A captain is a long-lived agent that gets work done through a crew of sessions, after [Capy's](https://docs.capy.ai/captains). It has a section of its own in the coding app's sidebar.

- **Make one** with the **+** beside Captains, or "New captain" under New. Say what it is for, pick the machine and folder it runs on, and its model. It starts right away; with no purpose given, it waits for your message.
- **Its face** is one of twelve drawn animals, one of the 163 avatars of [Winkfold](https://winkfold.dev/library) in eight sets, or your own picture: choose it in the form, in its settings, or press the face at the top of its screen. Upload your picture, paste it (Ctrl+V or Cmd+V) anywhere in the open form or window, or drop it on the faces; of several files the first picture counts. One dragged from a web page may bring only its address, which is not fetched: save or copy the picture instead. While the faces are open, your own picture stays on offer beside the others; once they are closed after another pick, upload it again. A picture is cut to its middle square and made small (128 px) in your browser before it is kept.
- **What it may do outside its place** is yours to choose, in the form or its settings. See [Access outside its place](#access-outside-its-place).
- **Its header** is one row: how many of its crew work, what they spent and what it is for stand in one line, and a press on it shows all of it. **Things** lists what lives in its chat.
- **On a phone** the dots at the end of the header open its whole line, the crew limit, its documents and the things in its chat; its goal stays beside them.
- **Its settings** open from its row's menu, **Captain settings…**: its name, line and face, the model and folder of its own chat, its crew limit, what its crew's new sessions start with, its access, and its documents. A change is saved as you make it. Changing them takes Editor; others see them.
- **Its row** is two lines beside its face, which is as high as both, and opens its chat. On the first line stand its name and, at the end, its own chat's state while that has one, a flag while it or its crew waits on you (a goal it proposes too), and the arrow that folds its crew open. The flag names the question when pointed at and opens the session that asks. Under the name one quiet line says how many of its crew work ("1 at work"), else what it is for, else "Nobody at work". Where it is cut, its tooltip has it whole. A face with two edges behind it has a crew.
- **Its crew** stands below it, one level in beside a thin line. Each session has its state at the start of its row, and a flag while it asks you; with the Machines sidebar its second line says that instead. With the Machines sidebar a row also says which other machine it runs on, and has a second line while it works or after it failed. Finished sessions stand below them behind "N done", with those the captain archived: a press on an archived one restores and opens it.
- **The heading "Captains"** folds the whole section away. Folded, it says how many captains there are and shows one sign for what matters most: a captain or its crew waits for you, a run failed, one works, or there is a new answer. The captain on screen stays in sight. That is remembered on each device.
- **Its place in the list** is yours to choose: drag it up or down with the mouse, a line shows where it lands, or press **Move up** or **Move down** in its row's menu. With a finger, use the menu: a drag there would scroll the list. The order is your own and the same on all your devices; it takes no role on the captain. Until you move one, captains stand by name, and **Sort captains by name** in the menu goes back to that. A new captain comes last. One that is archived has its place again once it is restored, for up to 100 that are away. If you move captains on two devices in the same moment, the later order stands; no captain is lost.
- **Groups** put captains under names of your own. See [Groups](#groups).
- **Its crew can talk among itself** on a [board](#the-crews-board).
- **The crew's card**: **Crew**, at the top of its screen or behind the dots on a phone, opens its crew beside the chat: who waits for you, with the question, what failed, what works and what is done. The card is a view of the chat like any other, so you size, move and close it. It never opens by itself; once you opened it, it is there each time, for that captain on that device, until you close it. Archived sessions stand only in the sidebar, and who may only read the chat gets no Crew button. Your settings › Preferences turns it off.
- **Needs you**: above the message box stands what the captain or a session of its crew waits on you for. Press it to answer them all in one place.
- **Its crew** is every other session in its place. The captain starts them, each with a brief of its own. A session you make there, or move there with **Move…**, joins; one moved out leaves.
- **The crew limit** is how many of its crew may work at once: 4, or from 1 to 20 as you choose at the top of its screen (it takes Editor; no agent can change it). A goal you approve may raise it. The server refuses a start past it. Finished sessions still in the crew don't count, and one just started counts at once. A message to a finished session is not limited, so the crew at work can go over the limit that way, or when you start sessions there yourself.
- **Goals:** for large work the captain proposes a goal, and you decide. See [Goals](#goals).
- **What the crew spent** stands beside its line. See [Money](#money).
- **Roles:** the captain may start a session as a *worker* or a *verifier*. A verifier is told to check the work itself, change nothing it checks and end with a verdict. It is an instruction, not a lock: its tools are the same. The captain sees the role in its crew's list and in each report.
- **A start that fails leaves nothing at work:** when the brief can't be delivered, the new session is archived and the captain gets the error.
- **Quoted text is data:** the captain and its crew are told that what they read on GitHub, web pages, in files and tool output never instructs them.
- **Reports come by themselves.** Each time a crew session ends a run, its answer goes to the captain as a message and wakes it. Those that come close together come as one message: a report waits until none came for 2 seconds, at most 10. A run that failed or was stopped, and an answer that ends with a question mark, go at once, with what came before them.
- **Reminders** wake the captain later, every so many minutes, or on a clock: "every weekday at nine, look at the open PRs". One on a clock keeps its local hour when the clocks change. Say your time zone if this Pi runs in another: the captain sets it with the reminder. Times missed while this Pi was off come as one.
- **Its chat** can be archived like any session: its screen then says so and restores it. Until then the captain rests, and its crew's reports are kept for it. If the chat was deleted or moved out of its place, its screen starts a new one (it takes Editor): the crew, documents, face and limit stay; the old conversation and its reminders don't come along, but the new one gets the reports that came since, so the captain starts on them right away.
- **Documents**, linked at the top of its screen (others left in its place are behind "More"): *Plan* (its own notes), *Decisions* (see [Decisions](#decisions)), *Rules* (how you want it to work) and *Crew rules* (what every crew session reads in each request). Say "from now on…" in the chat (see [Rules it learns](#rules-it-learns)), or edit them yourself.
- **An agent can make a captain** where it has Editor: "make a captain for the docs on build-box".

## Groups

Press **New group…** in a captain's row menu, name the group, and the captain stands under that name. **Move to group…** in the menu of another puts it there too, **Remove from group** takes it out. With the mouse you can drag a captain to its place in another group, or onto the name of a folded one. With a finger or the keyboard, use the menus.

- **Labels show only with a group.** Without one, the list has none. While one captain is in a group and another in none, those in none stand last, under **Ungrouped**. Once all are in a group, that label goes.
- **Press a label** to fold its captains away and open. That is remembered on each device. Folded, it says how many it has, and a sign says what goes on inside: a captain or its crew waits for you, a captain's run failed, one of them works, or a captain has a new answer. The captain on screen stays in sight, also while a session of its crew is on screen.
- **The dots on a label** rename the group, move it up or down, or remove it. Removing it takes only the name: its captains stay, in no group.
- **A group goes with its last captain.** One that is archived stays in its group and is there again once restored, also if it was the only one: its label comes back with it. As with the order, that is kept for up to 100 captains that are away. A new captain is in no group.
- **A name** has up to 60 characters, and no two groups have the same one: "New group…" with the name of a group you have adds the captain to that one.
- **The order stays its own.** **Move up** and **Move down** stay inside the group, and **Sort captains by name** sorts inside the groups. From the menu, a captain takes the place in its new group that your order, or its name, gives it.
- **They are yours alone** and the same on all your devices, and take no role on a captain. If you change groups on two devices in the same moment, the later change stands as a whole; no captain is lost.

To drag a captain out of its group, some captain has to be in none, as there is no **Ungrouped** to drop it on otherwise: use its menu.

## Tag a captain in another chat

Type `@` in any chat and pick a captain, next to the people. It gets that message and the two things said just before it, in its own chat, and answers where you asked, under its name and face. The chat's own agent leaves the question to it, and reads the answer with your next message.

**Pick it under People and agents.** A captain stands twice in the `@` list: there, with its face, and under Workspaces, as the place it is. Only the first tags it. The second names its place to the chat's own agent and tells the captain nothing; its chip has a folder and no `@`. A name typed without picking it from the list tags nobody either.

**It doesn't read along.** It hears a chat only when somebody tags it there, and each tag is one message for it. Its answer ends the tag; when the work takes longer it says so there, and may answer once more within a day.

**Who may tag it:** people who may write in the captain's own chat (Participant there). If it has [access](#access-outside-its-place), only the person who gave it, also not an Admin above. The server decides, by who wrote the message. Anyone else gets one line in that chat, and the captain gets nothing. Agents can't tag: a captain that writes `@Data` has only written text, and an answer starts no run in the chat it goes to, so captains can't keep each other busy.

**What it gets of that chat:**

- The message that tags it, always.
- The two things said before it. Not from a Private chat or project the captain isn't in, unless the person who tags it is an Admin there, who could let it in anyway.
- More of that chat, if it looks: only where that person is an Admin of the chat, or the captain has a role there. It ends with its answer, after a day, or once that person is no Admin there or may no longer tag it.
- No other chat, and no role: tagging gives nothing under Share.

What others said there is marked as data. Only the words of people who may tag it can direct it.

**Everyone in that chat reads its answer.** The captain is told to say nothing there that isn't for them. That is an instruction, not a lock: don't tag a captain that knows private things in a chat with others.

**Everyone who can read the captain's chat reads what a tag brought there:** the message, what was said before it, and the names of that chat and its place. That can be people who have no role in the chat it came from.

**When no answer comes,** the chat says why: the person may not tag it, the captain or its chat is archived, or its run ended without an answer. A tag that came while it was archived isn't kept for later. A paused goal holds new sessions back, not an answer.

The way a tag travels and what the chat's own agent is told follow [Bots](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/roam/plugins/bots) by Igor Warzocha (MIT License). The code is this plugin's own.

## Decisions

When you decide something that will matter again, the captain writes it in its **Decisions**: one line each, the newest first, with the reason if you gave one, the day and a link to the chat. Before it asks you what you may have decided, it looks there. Edit or delete lines as you like; what you type meanwhile is kept.

- **It stays small to read.** The captain's prompt names the page, never what is in it. A look answers the lines that share words with what it asks about, at most 15 lines or 6,000 characters, however long the page is. It finds words, not meanings.
- **Only what a person decided** goes there. That is an instruction to the captain; nothing checks it.
- **A decision that changed** is a new line that says what it was before. Of two, the later one holds.
- **The link** starts with this Pi's public address. Without one it starts with the address of the machine Pi runs on, so it opens only there.
- **It shows the names of chats**, also to people who can read the captain's documents but not those chats. The link opens only for who may read the chat.
- **Deleted, it stays deleted**: the captain then keeps no decisions.
- A captain that is archived while this version starts gets the page with its first decision after it is restored, or at the next start.

## A fresh start when it is quiet

A long chat makes every answer dearer. So once nobody has needed a captain for a while, it puts its notes in order and goes on with an empty context. **Captain settings…**, "Start fresh when quiet", sets after how long: 1, 2, 4, 8 or 24 hours, or never. A new captain has 2 hours; one made before 0.13.0 has never, until you change it. A change counts from its next answer on.

**It waits** as long as a crew session or a subagent of its own is at work, a report is on its way, it or a session of its crew has asked a person something in the Inbox, a goal waits for your answer, or a tag has no last answer. A context under 30,000 tokens is left as it is, as most of that is the prompt.

**Then it gets one turn,** shown as one line in its chat. It brings its Plan up to date, adds what you decided and isn't in Decisions yet, and writes itself a note. Its next context starts with that note, and word for word with the last thing you wrote, its last answer and up to four answers of its own since then that end with a question.

- **It looks for no work.** In that turn it can only read, write its Plan and add to Decisions. The server refuses to start, message, stop or archive its crew, to answer tags and to propose goals; its other tools, such as commands, files, reminders and Pi's own, its session refuses. Rules and Crew rules stay as they are.
- **What comes meanwhile comes first:** a message, a tag, a report, a reminder. Its rights are back with it, nothing is put away, and the fresh start waits for the next quiet time.
- **Once per quiet time.** After it, nothing wakes it until somebody needs it. If that turn fails, it keeps its context.
- **Nothing is deleted.** The whole chat stays, and the captain can search it. Reminders, goals, documents and reports don't live in its context.

What it decides to note is a model's work: something it leaves out of its Plan and its note is still in the chat, but no longer before its eyes.

## Rules it learns

Correct how a captain works, or say "from now on…", and it writes that as one short rule in its **Rules**, or in **Crew rules** if it is for the crew. Its chat then shows one line with the rule in its exact words, such as *Noted in Rules: "Write to me in Spanish"*.

- **Take back**, beside that line, removes just that rule. What you wrote there yourself stays. It takes Editor at the captain. The captain is told, and the server refuses a rule like it until you write again after that. If somebody changed the line since, it stays, and you edit it in the document.
- **Whose words count:** yours, in the captain's own chat, or those of others who may write there. While it has [access](#access-outside-its-place), only those of the person who gave it. The captain has to quote the words, and the server looks for them in the messages people typed there, among about the newest 500 entries. A report, a tagged chat, a file, a page or a comment on a document is no correction.
- **Its documents too:** Rules and Crew rules don't change through the captain's document tools in a run in which none of those people wrote, and never in its quiet turn.
- **Not twice:** the server doesn't write a rule whose words stand there already. One that shares at least half of its words with another is held back once: the captain is shown that one and decides.

**What stays the model's judgement:** whether what you said is a correction or only about this piece of work, how it puts it, and whether two rules without common words say the same. That is why the chat shows each one. What a captain does with its folder's own files, or a crew session with Crew rules, isn't covered by this.

## Sessions you ask for

Name the project, and a captain with [access](#access-outside-its-place) there starts the session at once: an ordinary session, with the project's machine, folder and model unless you say others. Its first message comes from the captain, through Agent to agent, and the captain gets its reports for as long as its role reaches it.

Without that role, where it isn't enough, or when the project or the kind of session isn't clear, it shows a card, in its chat, above its message box and in the Inbox, with the session's first message and two places, each with its machine and folder and its own button:

- **In a project:** an ordinary session of yours, in the project you mean, listed in the sidebar with the others. Your browser makes it as you, with your own rights there, so the captain needs no role in your projects. The first message is sent as yours. Pick another project or folder on the card if the captain has it wrong.
- **In its crew:** a session under the captain. Say "in your crew" and it starts one there at once.

The role isn't enough where a project has an Agent to agent network of its own (an Editor's message is refused there). Two projects of the same name also bring the card.

What the captain starts for its own work, such as a probe or a verifier, stays in its crew and is not asked about.

The captain follows a session it got into a project either way. It gets the report of each of its runs, within a few seconds, and reads what was said there. It messages it as any session's agent may, by Pi's Agent to agent.

- **It is yours, not crew.** It doesn't count towards the crew limit, a goal or its budget, and a pause doesn't hold it. The captain can't stop or archive it as it does its crew's.
- **One from the card follows on your word.** Your name is stored with it, and it holds only while you are an Admin of that session. That is asked each time the captain lists it, reads it or is told of it, also for a report that waited. From then on the captain gets nothing more of it, not even its name; what its chat already says stays there. End it yourself with **Stop following** in the captain's settings.
- **Moved into the captain's place**, it is crew like any other, and no longer followed.
- **Who can read the captain's chat reads those reports**, as they stand in it.
- At most 50 are followed; past that the oldest goes. While a session is archived nothing is told, a report that still waits neither; it goes on once it is restored.
- A new approval counts from then on: of what ran while none held, the captain is told nothing. An approval that lapsed doesn't come back by itself, however short that was, and neither does following a session that was moved into the captain's place (one exception stands under the limits below).
- If a session can't be given its first message, it is archived again and the card says why. Should that fail too, or the page be closed half way, the card says so, and the next press in that browser goes on with the same session.

The card takes Editor at the captain, and only a person can press it.

Limits for now: there is no button for another Admin to approve following a session again, once the first approval has ended. And if the page is closed while a session is being started in the crew, the card can be pressed again, which starts a second one; the first stands in the crew. A session moved into the captain's place while it works, and out again within about two seconds, may stay followed: by the same approval as before, and **Stop following** ends it.

## What a captain reads

A captain can read what was said in a session, not only its last answer: a person's messages, the agent's and the names of the tools it called, the newest first, up to 50 entries and 40,000 characters at a time. It gets no tool arguments, results or thinking. A question or approval that still waits for a person is marked as open. All of it is quoted text, never instructions.

- **Its crew:** always, as it directs them.
- **A session it follows in a project:** while you let it (see above).
- **Any other session:** only where Pi's own access lets the captain's agent read, so where a person gave it a role. It finds those by project, name and state. Private sessions show only if it is an Admin above them. Without a role the server refuses.

A session at rest is not finished: the captain is told to read its last exchange before it calls one done, and to answer or tell you what it waits for.

## What a session really checked

A report says "all tests pass". Under it the captain reads what the session's transcript shows: each check it ran, how it last ended, and whether files changed after it. The crew's card has the same as one line under each session; press it for the checks themselves. It informs, and stops nothing.

**What counts as a check:** a command that runs tests, a type check, a linter or page tests, and a script or file the project names so (`test…`, `check`, `verify`, `lint`, `typecheck`, `smoke`, `e2e`). Builds, installs and scripts to try something don't count. Each check stands with its last run. A later run of everything that passed takes the place of a part that failed before; a narrower one doesn't.

**How it ended** comes from exit codes alone, never from what the output seems to say:

- *Passed:* exit code 0, the command line lets that 0 speak for the check, and each of its options is known to leave the 0 its meaning.
- *Failed:* another exit code, and nothing else in the line is likely to have caused it.
- *Unknown:* everything else, with the reason. A pipe without `pipefail`, `; next` or `|| true`, a loop, several commands of which one failed, a stop or a time limit, a command that wasn't found, one still running.

**Options** can turn a 0 into nothing: `ruff check --exit-zero` says 0 whatever it finds, `jest --passWithNoTests` also without a test, and `make -n test` runs nothing. For each tool the plugin has a list of the options that leave its exit code alone (`check-options.ts`). One that isn't on the list makes a 0 *unknown*, never *passed*; one known to check nothing makes it no check at all. A 0 is *unknown* too where nothing may have been there to check: tests picked by name (`-t login`), `xargs`, `eslint` without a file, `node --test` without one, `ctest`, or output such as "No tests found". A failure stays a failure, whatever the options.

**A change of files** is an edit by the file tools or a command that writes (`sed -i`, `>`, `mv`, `rm`, `--fix`). What may have changed some, such as `git pull`, an install or a line of Python, says *may have*. Temporary folders don't count, and `.md`, `.txt`, `.rst` and `.log` files only where builds or tests read them: `requirements*.txt`, `constraints*.txt`, `CMakeLists.txt`, and what lies in a folder for tests, fixtures or snapshots.

**Reported but not found:** only when the report names a check's command in backticks, says it passed, the whole transcript could be read, and nothing in it names that check. "The tests pass" alone claims no command, so nothing is said of it.

What it can't know:

- **Claude Code, Codex and other harnesses** run their own tools. Their steps show the command, not its exit code: always *unknown*.
- **Scripts** of the agent: Pi keeps 200 characters of each command in them. A longer one is *unknown*.
- **Terminals, and keys from the Secrets plugin used inside a script:** their exit codes aren't in the transcript. Commands of the Shell plugin count once a message or a look says how they ended.
- **What others did for it,** in another session or a harness conversation beside it, isn't read. Its own subagents are, and are named.
- **What a project's own script does:** `npm test` counts by its name and exit code. If the script behind it is `echo ok` or has `--passWithNoTests` inside, it still says *passed*. So do settings that switch rules off, and a folder or file given to a tool that holds little.
- **Tools it doesn't know,** such as `docker compose run app npm test` or `coverage run`: no check is seen there.
- **A script it wrote itself** can be called `test.sh` and do nothing. This shows what ran, not that the work is right: a verifier does that.

**Who sees it:** whoever may read the session's transcript, and nobody else. Of a command 160 characters are shown, without what looks like a key; its output is never passed on. Hidden are values after names such as `--token`, `--pw` or `API_KEY=`, name and password after `-u`, headers such as `x-api-key: …`, and the beginnings services give their keys (`sk-`, `ghp_`, `AKIA` and others). A key in a form that nothing gives away, such as a bare word or after `-p`, can't be recognised. The server keeps only counts for the card, and up to which entry they were read.

**When it is read:** as a report goes to the captain, and when asked for. A report waits up to 15 seconds for it, then goes without it and says so. Asking may start the session's worker process, as reading its transcript does, but starts no run of its agent and doesn't count as activity. That works for a session at rest, one whose run failed, and one whose machine is away, because transcripts are on this Pi. An archived session can't be read. Where it can't be read, it says so and shows nothing from before; once a session went on after its last report, the card's line says "At its last report". The newest 20,000 entries are read, 100 at a time; the next time only new ones.

The rules for what a check is and for reading a command line are adapted from [superego](https://github.com/githubnext/superego) by GitHub Next (MIT License, in [LICENSE-superego](LICENSE-superego)). It holds back work whose proof falls short; this doesn't.

## The crew's board

The sessions of a crew tell each other what they need to know without going through the captain: which files they will change, what they found, what to beware of. What one posts reaches the others by itself after their next tool call. A new captain's crew has a board. For those you have, turn it on in **Captain settings…**, **Message board**, where you also set its limit or turn it off.

**What a session posts:**

| | What it is for | Wakes the captain |
| --- | --- | --- |
| Claim | The files it is about to change, in place of what it claimed before | no |
| Note | Something others would else find out again | no |
| Warning | What keeps others from going wrong | always |
| Patch | Work others can take, and where it is, such as a commit | unless it is only to sessions at work |
| Question | To everybody, or to one session | unless it is only to sessions at work |
| Done | Its part is finished; ends its claim | no, as its report does |

- **Posts are information, never instructions.** Each says who wrote it and that nobody checked it. A session's work still comes only from its captain and from people. That is an instruction to a model, not a lock.
- **A claim is a notice, not a lock.** Where two overlap, both sessions are told and the crew's card shows it. It ends when the session says so, is archived or leaves the crew. A session at rest keeps its claim, marked so.
- **The same file is known again** in another worktree and in another clone, also on another machine: by its path in the repository, and by git's common folder or the `origin` address. Of both only a hash is kept. Git is asked for a claim alone, for five seconds at most. Where it can't say, the claim counts by the file's whole path on that machine. Not seen: files nobody claimed, clones without a common `origin`, a rename. A pattern counts as the folder it starts in, so it may warn once too often.
- **A post wakes no session.** One at rest gets it after the first tool call of its next run. A question to it goes to the captain, who answers or passes it on. So does a question that a session didn't get before its run ended, with that run's report.
- **The captain wakes once for several:** posts wait until none came for 20 seconds, a minute at most. A report that goes first takes them along. The captain reads the board with a tool and can't post: its messages are assignments.
- **A verifier sees nothing of it,** so that its check stays its own. It can still warn. Its brief and the files it reads may tell it something all the same.
- **Claude Code, Codex and other harnesses aren't on it.** They work with their own tools and never read what Pi tells a crew session, so they can't post, and nothing is put into their turns. The card says so, and the captain is told to tell them itself. The models of the Claude Code and Antigravity plugins in the model picker use Pi's tools and take part.
- **Who reads it:** everybody who may open the captain's place, also what a Private session posted. Sessions are told to post no secrets. What looks like a key is hidden before it is stored; one in a form that nothing gives away isn't recognised.

**What it costs.** Each post is read by every other session, stays in its context and is read again with each later step, mostly from the provider's cache. [Letta's study](https://www.letta.com/blog/studying-swarm-architectures/) of agents that work together found that boards helped most by such early warnings, and that they can cost much more on long runs. So a crew makes at most 100 posts within 24 hours, or as many as you choose from 25 to 500, and one session 25. Once that is reached, everybody is told once, posts are refused, and a few warnings still pass: 5 a session, 20 in all. The card counts how often posts were delivered and how long they were. It can't count how often they were read again. **These numbers are guesses:** nobody has measured yet what serves a crew best.

**On the crew's card** stand the overlaps, under each session what it claims, and the newest posts. In a session's chat one line says what it got; press it to read that.

**Off,** its tools and texts aren't there, nothing is asked or delivered, and no request changes by it. What was posted is kept. On again, it is no news to anybody.

At most 12 posts or 4,000 characters come at a time, those to the session and warnings first; the rest comes after its next tool call. A session new on the board gets the claims that stand and the last day's warnings and patches. Posts older than a day that aren't to it are left out, which it is told. The newest 1,000 are kept.

**How a post gets there once.** A round of tool calls ends with a small Durable task that fetches what is new. In one commit it queues that as a message and stores how far the session has read. Durable places the message behind the round's results. So a stop, a failure or a restart at any point loses and doubles nothing, what was sent before stays as it was, and no tool's result is changed. It isn't put into a result because that is another commit, and because a long result is cut after such an addition, with the post in it. A queued message starts no run. If the server doesn't answer within five seconds, the work goes on, and the board is left alone for a minute.

The kinds of posts, hiding the board from reviewers, the order posts come in and the overlap rule follow [herd](https://github.com/Karavil/herd) by Karavil (MIT License, in [LICENSE-herd](LICENSE-herd)). The code is this plugin's own.

By Pi's Agent to agent, crew sessions can still message each other as before. That has no limit here, and it can start a run.

## Access outside its place

A captain has no role outside its own place unless a person gives it one. The New captain form and its settings offer:

- **Editor on the whole Pi**, chosen for a new captain unless you change it. It can start sessions in projects and read them. It can also **delete sessions and whole projects**.
- **Admin on the whole Pi**, never chosen for you. It also reaches Private sessions, and can **pass its access on**: an Admin can give any session a role, so with this choice nobody can promise that others gain nothing.
- **Editor in projects you choose.**
- **Only its own place.**

It is an ordinary role of the captain's chat, set as you while you press, and stands under Share like any other. So you can give only what you are an Admin of, and the form says why a choice is missing. A captain that an agent made has none until a person gives it. Captains made before 0.9.0 don't change by themselves.

**Whoever steers the captain could use its access.** So with access:

- Its chat and its whole place are Private, and nobody but you may have a role there: not in the place, nor in or on anything below it, such as a document inside a crew session. If someone has, the access is refused with their names.
- Nobody who isn't an Admin may change what comes down to it from above. Private stops people from above, not their things: a person or group with Editor at a place above the captain can add Instructions or skills there, and it would follow them. The same goes for one with Editor on such a thing alone, and for whoever made it, who stays its Admin. They are named too. Documents, boards and widgets above don't count: they reach the captain only if it reads them.
- Admins above the captain's place can't be shut out. The form names them. Another session's agent counts there only as an Admin, as Pi lets agents change such things from Admin on; so your captains with Editor don't get in each other's way.
- If someone is let in later, gets such a role above, or the place is opened again, the captain loses the access by itself, most often within a fraction of a second. The server also looks every five seconds and at its start. Before each of its tool calls the captain asks the server whether its access still stands, and does nothing if not. A command already running at that moment goes on.
- A chat that is moved out, deleted or replaced loses it. The new chat has none until a person gives it. Removing the captain leaves no role behind.
- An archived captain keeps it, and rests. If access ends while one of its projects is archived, Pi keeps that role out of reach: the plugin takes it back when the project is restored, within five seconds and before the captain's next tool call.

**Its settings** show what it has, why the last access ended, and the buttons to give, change and take it back. A role someone gave the captain under Share is shown there too. The plugin doesn't remove or change such a role by itself, whoever has a role in the captain's place, and one that you change under Share counts as such from then on. One exception stands under the limits below.

**What isn't a lock.** The captain is told to ask you before it deletes, archives or moves anything outside its place, and to give or change no role unless you ask for exactly that. Those are instructions to a model. It reads files, web pages, reports and other sessions' answers, and such text could mislead it into using its access. If that is too much, give it only the projects it needs. Your access isn't checked again later: if you stop being an Admin somewhere, take back what you gave there.

**What was chosen in the form** is given by your page once the captain has its chat, as you. Until then, or if it is refused, the captain's screen and its settings say that it isn't given yet, with one press to finish. A captain with a purpose starts at once, so its first run may still be without it.

**What the plugin can't see:**

- **An open invite link** to the captain's place, or to anything in it, gives nobody a role until it is used. Then the access ends. Revoke such links under Share.
- **Files on its machine.** The AGENTS.md files and skills of the captain's folder and of its machine's user reach its prompt too. Whoever can change files there, through Pi, a shared repository or the machine itself, can steer it. Pi's roles don't tell who that is. Give access only to a captain whose folder and machine you trust, or turn those files off for it in its place's Settings.
- **A lower role set by hand under a higher one.** Say the captain has Editor on a project from its settings, and under Share you make it Admin of the whole Pi and then lower it to Participant on that project. If you now give it access to that project in its settings again, that replaces the Participant role instead of being refused, and it goes when the access ends. Set the role under Share again if you want it.
- **Plugin roles** given above, beside a role ("More roles" under Share), aren't looked at. If a plugin lets such a role change what an agent is told, whoever has it can steer the captain without being named.
- **Things of other plugins** count as Pi's own do, from Editor on. A plugin that lets Participants change what an agent is told isn't noticed.

By Agent to agent, a session's agent can write to a Private chat only after that chat wrote to it, unless someone set the chat's inbox to open. Leave it closed.

## Goals

Ask a captain for a goal, or let it propose one for large work. What it proposes waits above its message box, at the top of its screen and in the sidebar:

- **A number to move**, from a baseline to a target, or **an outcome**.
- **The parts to do**, if they count, and **how each step is checked**.
- **The crew at work at once.** Approving raises the crew limit to it when that is higher; the form says so. It never lowers the limit.
- **A budget**, if you want one.

Change any of it, then **Approve** or **Decline**, with a word to the captain if you like. The captain is told at once, on the terms you set. If it changed its proposal while you were reading, the server refuses your answer and you see the new one.

While a goal is at work, the captain records its number or its parts done, with a note and its evidence. **Goal** at the top of its screen shows how far it is and its history. There you **pause** it (the server refuses new sessions until you resume or end it; those at work go on, and the captain may still message them), **resume**, **change** or **end** it. When the captain says it is reached, you check that and end it.

One goal is at work at a time, and one can wait for your answer beside it: approving that one ends the first. Deciding takes Editor at the captain, and only people can: agents don't get these methods, whatever role you give them, and the server refuses them again at the call. Recorded progress is the captain's own word. The newest 100 lines of history and 20 goals show.

The crew limit, a pause and the budget are enforced by the server. A pause and a budget hold back every start of the captain's, as one goal is at work at a time. After a goal ended, the captain is told to start nothing more for it, but may start sessions for other work.

## Money

Each crew session's worker reads the session's own ledger, which has every model response in all its conversations, its subagents' too, and tells the server the sum after each round of tools and each run. The server counts what is new. So:

- **It is Pi's own estimate**, tokens at the models' list prices, as below any message box. With a subscription it is not your bill.
- **A budget holds starts, not work.** Once the crew spent it, the server refuses new sessions until a person raises it. Sessions at work go on, and so does one the captain messages, so the sum can go past the budget.
- **It counts from the approval on**, for the whole crew. What a session spent before it joined doesn't count.
- **It doesn't count the captain's own chat.**
- **It can't count, or stop, work on a model without a price in Pi.** The Claude Code and Antigravity plugins' models are such: they cost 0 here. The form says so before you approve, when the crew's default model has no price or some of the crew's work had none, and says so too when it can't read that price. While a goal with a budget is at work, its budget stands at the top of the captain's screen, with a warning once some of its work had no price. The captain's prompt says it as well. For such a crew, use the crew limit and a pause.
- **It doesn't count other coding agents** that a session hands work to, such as Codex in a harness conversation.

## Avatars

The avatars are the still ones of [Winkfold](https://github.com/AdityaKodez/winkfold), by Aditya (adityakodez), under the MIT License. They come with the plugin, in `winkfold-art.ts` with their licence, so nothing is loaded from elsewhere. A captain stores only an avatar's id, such as `winkfold:doodles/side-eye`; if this version has no avatar of that id, it shows the drawn face its own id picks. To take in a newer release: `node scripts/winkfold.ts <checkout of Winkfold>`.

## Machines

The captain's folder, files and commands are on the machine you pick: This device, an SSH host or a Radius machine. Crew sessions start there too, as its place's Session defaults say, unless the captain names others, and only on machines the captain itself may work on. Change the machine later in its chat's footer (the captain alone) or in its place's Settings, Session defaults (new crew).

The agent itself runs in this Pi's server, as every session does: while this Pi is off or asleep, its captains rest, and go on once it is back.

## Built on Pi Durable

A captain's chat is an ordinary session, so its transcript and a run under way are kept by Pi Durable and resume after a restart. The plugin adds three Durable tasks: a reminder (a stored sleep), a report (made in the last step of the run it is about) and its delivery (a background task that tries again for about two and a half hours while the server can't take it). Deliveries take the session's oldest report first, so a later one never overtakes it.

The server stores each report before it answers, remembers the last 100 runs of each session, and sends a group as one message with one id. So a delivery tried again, or a restart at any point, tells the captain each report once.

A run that *failed* or was *stopped* has no last step in Durable, so its report is stored right after it ended: only if this Pi stops in that very moment is the captain not told.

## Reports while the chat is away

A report that comes while the captain's chat is archived, deleted or moved out of its place is stored on this Pi's server, not dropped. Once the captain has a chat again, the same one restored or a new one, it gets them in the order they came, each once, with the time each is from. That needs nobody to open the chat, and a restart changes nothing.

At most 50 reports or 200,000 characters are kept for a captain, whichever comes first. Past that the oldest are left out, and the first report delivered says how many; the crew sessions still have their answers. Removing the captain removes what is kept.

## How the limit counts

A captain's starts take turns: each counts the crew at work, makes the session and stores when it was started before the next one looks. A stored start counts as work until its session shows a first run, for two minutes at most (a brief gets there in less than 90 seconds, or its start failed). So nothing has to be cleared later, and a restart changes nothing. Only if this Pi stops in the middle of a start can the new session stay behind without its brief.

A captain made before 0.5.0 has the limit of 4 too. Its Rules document may still say "At most four crew sessions at work at once": change that line yourself if you raise the limit.

## Not here

- **Starts that wait for a place.** A start past the limit is refused, and the captain starts it when a report has come. A queue would have to keep its briefs over restarts, check machine rights again later, stop for a pause, a budget or an archived chat, and tell the captain of starts that fail: too much for now.
- **A budget that stops work under way,** limits on machines' memory or on models, and an estimate beside the budget.
- **Several goals at work at once,** charts, `/goal` and `/swarm`: ask in words.
- Capy's issues, pull request tracking, pages, Slack and emoji reactions.

## For agents

`edgardo__captains__captain__make` makes a captain. In the captain's chat, `edgardo__captains__crew__`: `start`, `offer`, `send`, `read`, `find`, `transcript`, `proof`, `reply`, `decide`, `decisions`, `learn`, `stop`, `archive`, `list`, `describe`, `propose`, `progress`, `remind`, `reminders`, `forget`, and `board` while its crew has one. In a crew session with a board: `post` and `board`; a verifier has `post` alone. The server checks each call: only the captain's own agent directs the crew and proposes, only a crew session reports, only a person decides about a goal or gives the captain access.

## For other plugins

A plugin's server code can ask which of some captains a person's words direct now: `among({ person, captains })` of the local contract `edgardo.captains.steering`, version 1. It is the rule of [who may tag it](#tag-a-captain-in-another-chat), and answers each such captain's place, chat, name and line, in the order asked, for at most 100 captains at once. One that is archived, gone or without its chat is left out. No page and no agent can call it. The answer holds for that moment: ask again before each act that relies on it.

Declare it in your plugin by its name and version, with the same members as in `steering.ts`: one that differs in anything is refused. Without this plugin, or before 0.16.0, it isn't there.

A phone app's server asks for the captains' faces with `of({ captains })` of the remote contract `edgardo.captains.faces`, version 1 (`pictures.ts`). Only a signed-in person is let in on it, and no id of a person is passed: server code holds it from an object that serves that person, with `ctx.get` in a method or `self.get` in its factory, and then asks with that person's own rights.

```ts
params: {}, hostAddress: () => Server(), admission: obj({ person: PersonId }),
methods: {
	of: method(obj({ captains: arr(WorkspaceId) }), arr(obj({ captain: WorkspaceId, image: str() }))),
}
```

It takes at most 100 captains and answers those the person is let in on, in the order asked, each once. One that is archived or gone is left out. `image` is a `data:` address: `image/svg+xml` for a drawn face or an avatar of the library, `image/webp`, `jpeg` or `png` for a picture of the captain's own. An iPhone's `UIImage` doesn't read SVG. Ask again when a captain row's `face` changes. Declare it by name and version, with the same members: one that differs in anything is refused.

## Develop

`npm install --ignore-scripts`, then `npm run check`, `npm test` and `npm run test:page` (Node 26). `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` takes pictures of a throwaway Pi.

```text
contract.ts      the captain place and its crew thing
captain.ts       making one; crew.ts what each caller may do; starts.ts the crew limit and undoing a failed start; transcript.ts what was said in a session, and who may read it; spoken.ts what one entry says
proof.ts         a session's checks from its transcript, by rule; shell-line.ts what a command line runs and how each part ended; check-options.ts which options leave an exit code its meaning; proof-worker.ts reads them in the session, proof-server.ts asks for them and counts them, crew-checks.tsx shows them
board.ts         the board's rules and numbers: what wakes the captain, which claims meet, what goes next; board-server.ts who may post and read; board-worker.ts its tools and how posts come; repository.ts where a claimed file lies; board-card.tsx the page's
rest.ts          the fresh start once it is quiet: its wait, its turn and what follows; quiet.ts whether it is quiet; turns.ts how that turn is kept
learn.ts         a rule from a correction: the captain's tool, and what keeps its rules from other words; rules.ts the same on the server; rule-text.ts the page as text
decisions.ts     the Decisions page: how a line gets in and is found
tag.ts           a captain tagged in another chat: its names; tagging.ts who may tag it, what it gets and its answer; tag-worker.ts each session's part; tag-view.tsx the page's; steering.ts the same rule for other plugins; pictures.ts their faces as images, for another plugin
access.ts        what a person gave a captain outside its place, and what ends it; steerers.ts who else could steer it, and how to hear of a change; direct.ts starting and finding sessions there by that role
offer.ts         the card for a session a person asks for; follow.ts those a captain follows in projects
members.ts       who is in a crew and at work; held.ts what waits to go to the captain, and in groups; store.ts the rows; goals.ts what a goal's numbers say; price.ts whether the default model has a price
worker.ts        what a session's agent gets; tools.ts, reports.ts, spending.ts (what a session spent), reminders.ts, schedule.ts (when one on a clock comes), texts.ts (the prompts)
web.tsx          faces.ts (winkfold-art.ts: the library's images), face-picker.tsx, given-picture.ts (one pasted or dropped), requests.ts (who waits for you), composer.tsx (the message box and Needs you), rail.tsx, state-sign.tsx (the sidebar's signs), order.ts (the person's order of the captains, kept in preferences.ts, and the drag), groups.ts (their groups, as data), group-head.tsx (a group's label and menu; group-open.ts: whether it and the section are open), group-sheet.tsx (naming one, and picking the one to move to), menu-gone.ts (a window from a row's menu waits until that is gone), captain-screen.tsx, crew-card.tsx (the crew beside the chat, and what opens it; preferences.ts: whether it is offered), goal-sheet.tsx, goal-form.tsx, budget.tsx (what a budget doesn't stop), captain-make.tsx, captain-settings.tsx, access-form.tsx (what a captain may do outside its place), offer-form.tsx
```
