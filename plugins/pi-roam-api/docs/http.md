# The HTTP API

Every route of the API, what it takes and answers, and how it refuses. All of it is JSON.

The API is at `/x/edgardo.api/v1` on your Pi's address; the API page shows it whole. Send your key with each request. A key in the address doesn't count: addresses end up in logs.

```sh
API=http://127.0.0.1:8799/x/edgardo.api/v1
curl -s "$API/projects" -H "Authorization: Bearer $PI_ROAM_API_KEY"
```

## Routes

| Route | Key needs | What it does |
| --- | --- | --- |
| `GET /` | Read | What this key may do |
| `GET /projects` | Read | Projects |
| `GET /projects/<project>/machines` | Read | Machines its sessions can work on |
| `GET /projects/<project>/models` | Read | Models its new sessions can use |
| `GET /sessions` | Read | Sessions, the last active first |
| `POST /sessions` | Start | Starts a session |
| `GET /sessions/<session>` | Read | How a session stands |
| `GET /sessions/<session>/messages` | Read | What was said in it |
| `POST /sessions/<session>/messages` | Send | Sends a message |
| `GET /sessions/<session>/messages/<message>` | Read | What became of a message; waits if asked |
| `POST /sessions/<session>/stop` | Send | Stops the agent's run |

The first one has no slash at its end: it is `$API` itself. Times are milliseconds since 1970.

## Start a session and wait for its answer

```sh
curl -s "$API/sessions" \
  -H "Authorization: Bearer $PI_ROAM_API_KEY" \
  -H "Idempotency-Key: nightly-2026-01-31" \
  -d '{"project": "<project>", "message": "Run the tests and tell me if we can ship."}'
```

```json
{ "session": "0193…", "message": "5f2c…" }
```

| Field | |
| --- | --- |
| `project` | The project's id. Required |
| `message` | What the agent is asked, up to 200,000 characters. Without it the session waits for its first message |
| `name` | The session's name. Without it, its first message names it |
| `model` | `{ "provider", "model", "thinking" }`, as the project's models are listed. `thinking` is `medium` unless you say. Without `model`, the project's own |
| `location` | `{ "machine", "folder" }`. Without `folder`, a new empty one. Without `location`, where the project's sessions start. Only for a key for all projects |

Then ask for the answer, waiting up to 60 seconds. Ask again while it is `queued` or `working`:

```sh
curl -s "$API/sessions/<session>/messages/<message>?wait=60" -H "Authorization: Bearer $PI_ROAM_API_KEY"
```

```json
{ "id": "5f2c…", "state": "answered", "answer": "All 214 tests pass.", "at": 1769846400000 }
```

| `state` | |
| --- | --- |
| `queued` | It waits until the agent's run is over |
| `working` | The agent is at it |
| `answered` | `answer` has its words |
| `failed` | The run broke; `reason` says why: `model_error`, `no_model` and others |
| `stopped` | Somebody stopped the run |
| `ended` | The run is over and left no words |

A question the agent puts to a person with a card in Pi isn't shown here: it is answered in Pi.

## Send a message

```sh
curl -s "$API/sessions/<session>/messages" \
  -H "Authorization: Bearer $PI_ROAM_API_KEY" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{"text": "Now fix the two that fail."}'
```

It answers `{ "message": "…" }` once the message is in the session. While the agent works, the message waits for the run to end; with `"whenBusy": "steer"` the agent reads it at its next step.

The agent reads it as a message of the person who made the key, sent through a script with that key. If your script passes on text from others (an issue, a mail), say in the message which part that is and that it is not an instruction. It lowers the risk that the agent obeys it, but doesn't remove it.

## Ask once, act once

`POST /sessions` and `POST …/messages` need an `Idempotency-Key`: 8 to 200 characters without spaces. Take a new one for each thing you want done, and the same one when you ask again because no answer came. A repeat acts once and gives the same answer, for 30 days. If the session has moved out of the key's projects since, or is archived or deleted, the answer is `not_found`, and nothing is sent. The ids of one key never meet those of another.

The same id with another body is refused with `request_id_used`. `start_unknown` means the server stopped in the middle of the start: look in the list of sessions, then ask with a new id.

## Read

- `GET /projects` gives each project's `path`, the names from the top down to it. For a key limited to projects it starts at the key's own project.
- `GET /sessions` takes `project`, `state` (`idle`, `working`, `failed`) and `limit` (1 to 200, else 50). `more` says whether there are others. A `project` this key doesn't reach gives an empty list.
- `GET /sessions/<session>` adds the model, the location and the run's `state`: `idle`, `working`, `failed` or `stopped`.
- `GET /sessions/<session>/messages` gives a page, oldest first. `limit` (1 to 100, else 50) counts the entries looked at. Results of tools are among them and left out, so a page may hold fewer lines or none. While `before` isn't `null`, pass it on for the page before.

```json
{
  "messages": [
    { "id": 2, "from": "person", "name": "Ann", "text": "Run the tests.", "at": 1769846390000 },
    { "id": 3, "from": "agent", "text": "", "tools": ["bash"], "final": false, "at": 1769846391000 },
    { "id": 5, "from": "agent", "text": "All 214 tests pass.", "tools": [], "final": true, "at": 1769846400000 }
  ],
  "before": null
}
```

`from` is `person`, `agent`, `subagent`, `other_session` or `plugin`. For a key limited to projects, the `name` of an `other_session` is empty, as that session may be beyond them.

## Refusals

```json
{ "error": { "code": "not_allowed", "message": "This key may not start sessions." } }
```

| Status | `code` | |
| --- | --- | --- |
| 400 | `bad_request` | Something is missing or has the wrong shape; the message says where |
| 401 | `no_key`, `bad_key` | No key, or not a valid one |
| 401 | `key_revoked`, `key_expired` | The key was right once |
| 403 | `not_allowed` | The key, or the person who made it, may not do this, or Pi doesn't offer the model or place asked for |
| 403 | `maker_lost_access` | The person who made the key is no longer an owner |
| 404 | `not_found` | It isn't there, or isn't for this key. Also: the API is off, or doesn't answer from outside |
| 409 | `request_id_used`, `start_unknown` | See "Ask once, act once" |
| 413 | `too_large` | The body is over 256 KiB |
| 429 | `too_many` | Wait as many seconds as `Retry-After` says |
| 503 | `unavailable` | Pi couldn't do it now; try again |

When Pi refuses what was asked for, a key for all projects gets Pi's own words. A limited key gets a general sentence, as those words may name places beyond it.

Pi itself answers 403 in plain text to a request from another website or for a host name it doesn't know.

## The command-line client

`cli/pi-roam-api.mjs` wraps all of this, sends again what got no answer, and makes the ids. It reads the key from `PI_ROAM_API_KEY`, or from the file `PI_ROAM_API_KEY_FILE` names. It never takes a key as an argument, where other programs could see it.

```sh
pi-roam-api start Webshop - --wait --text < prompt.txt
pi-roam-api sessions --project Webshop --state working
pi-roam-api send <session> "And the linter?" --wait
```

| Exit code | |
| --- | --- |
| 0 | It worked |
| 1 | It was refused, or the agent's run failed or was stopped |
| 2 | A wrong command, or no key |
| 3 | The answer hadn't come in time |
