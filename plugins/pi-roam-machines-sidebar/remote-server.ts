// Reaching another machine's Pi from this Pi's server: reading its sessions through the machine's connection (the Pi's
// own data folder, read only), and asking Radius for an address that signs the owner in at that Pi.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { RadiusAccessValue } from "@earendil-works/pi-roam/v1/server/radius";
import type { RemoteAnswer, RemoteArchived, RemoteSession } from "./remote.ts";
import { repoIn } from "./repo.ts";

/**
 * Reads the Pi on `host`'s machine: the sessions in its store (`pis/default`, the default Pi), not archived, newest
 * first, with the project each is in. Read only.
 */
export async function readRemotePi(host: MachineHost, ctx: Context): Promise<RemoteAnswer> {
	let out = "";
	let err = "";
	const result = await host.env.exec(
		["python3", "-c", SCRIPT],
		{
			timeout: 25_000,
			onOutput: (text, _context, info) => {
				if (info.stream === "stderr") err += text;
				else out += text;
			},
		},
		ctx,
	);
	if (!result.ok) return { sessions: [], projects: [], why: result.error.message };
	if (result.value.exitCode !== 0)
		return { sessions: [], projects: [], why: err.trim() || `Exit ${result.value.exitCode}` };
	const line = out.trim().split("\n").at(-1) ?? "";
	if (line === "") return { sessions: [], projects: [], why: "No answer from this machine's Pi." };
	try {
		const parsed = JSON.parse(line) as {
			sessions?: RemoteSession[];
			archived?: RemoteArchived[];
			projects?: { id: string; name: string; folder?: string; config?: string; parent?: string }[];
			server?: string;
			root?: string;
			why?: string;
		};
		if (parsed.why !== undefined) return { sessions: [], projects: [], why: parsed.why };
		const answer: RemoteAnswer = {
			sessions: (parsed.sessions ?? []).map((s) => ({ ...s })),
			projects: (parsed.projects ?? []).map(({ config, ...project }) => {
				const repo = config === undefined ? undefined : repoIn(config);
				return repo === undefined ? project : { ...project, repo };
			}),
		};
		if (parsed.archived !== undefined) answer.archived = parsed.archived;
		if (parsed.server !== undefined) answer.server = parsed.server;
		if (parsed.root !== undefined) answer.root = parsed.root;
		return answer;
	} catch {
		return { sessions: [], projects: [], why: "This machine's Pi answered in an unknown way." };
	}
}

/** The Python (3, standard library only) reading the default Pi's store on the machine. */
const SCRIPT = `
import sqlite3, json, os, sys
home = os.path.expanduser("~")
cands = []
for base in (home + "/Library/Application Support/Pi/pis/default", os.environ.get("XDG_DATA_HOME", home + "/.local/share") + "/pi/pis/default", os.environ.get("XDG_STATE_HOME", home + "/.local/state") + "/pi/pis/default"):
    cands.append(base + "/server/store.sqlite")
path = next((p for p in cands if os.path.exists(p)), None)
if path is None:
    print(json.dumps({"sessions": [], "projects": [], "why": "No Pi data on this machine."}))
    sys.exit(0)
try:
    con = sqlite3.connect("file:" + path + "?mode=ro", uri=True)
    places = {r[0]: (r[1], r[2], r[3]) for r in con.execute('select workspace, name, kind, parent from "pi.things.store:pi.things.workspaces" where archivedAt = 0')}
    rows = []
    for wid, name, parent, touchedAt, attention in con.execute('select workspace, name, parent, touchedAt, attention from "pi.things.store:pi.things.workspaces" where kind = ? and archivedAt = 0', ("pi.sessions.session",)):
        par = places.get(parent)
        # Inside an archived place: archived with it.
        if parent is not None and par is None:
            continue
        item = {"id": wid, "name": name, "touchedAt": str(touchedAt)}
        if attention in ("working", "failed"):
            item["status"] = attention
        if par is not None and par[1] == "pi.coding.project":
            item["parent"] = parent
        rows.append(item)
    rows.sort(key=lambda r: int(r["touchedAt"] or 0), reverse=True)
    projects = [{"id": wid, "name": name, **({"parent": parent} if places.get(parent, ("", ""))[1] == "pi.coding.project" else {})} for wid, (name, kind, parent) in sorted(places.items(), key=lambda kv: kv[1][0].lower()) if kind == "pi.coding.project"]
    # Where each project works and its repository's config; without them the projects are still there.
    try:
        kinds = {r[0]: r[1] for r in con.execute('select thing, kind from "pi.things.store:pi.things.places"')}
        homes = {}
        for wid, text in con.execute('select p.workspace, d.defaults from "pi.things.store:pi.things.places" p join "pi.sessions.defaults-store:pi.sessions.defaults" d on d.sessionDefaults = p.thing where p.archivedAt = 0'):
            chosen = (json.loads(text) or {}).get("location") or {}
            if chosen.get("kind") == "folder" and kinds.get(chosen["location"]["machine"]) == "pi.environments.this-device":
                homes[wid] = chosen["location"]["folder"]
        def read(path):
            try:
                with open(path, encoding="utf-8", errors="replace") as f:
                    return f.read(65536)
            except OSError:
                return None
        def config(folder):
            text = read(folder + "/.git/config")
            if text is not None:
                return text
            own = read(folder + "/.git")
            if own is None or not own.startswith("gitdir:"):
                return None
            at = os.path.join(folder, own[7:].strip())
            return read(os.path.join(at, (read(at + "/commondir") or ".").strip(), "config"))
        for each in projects:
            folder = homes.get(each["id"])
            if folder is not None:
                each["folder"] = folder
                text = config(folder)
                if text is not None:
                    # Its remotes alone: a config may hold more.
                    each["config"] = "\\n".join(l for l in text.splitlines() if l.lstrip().startswith("[") or l.strip().lower().startswith("url"))
    except Exception:
        pass
    # What a restore brings back: its place is still there. A captain's own are its captain's.
    archived = []
    for wid, name, parent, at in con.execute('select workspace, name, parent, archivedAt from "pi.things.store:pi.things.workspaces" where kind = ? and archivedAt != 0 order by archivedAt desc limit 1000', ("pi.sessions.session",)):
        par = places.get(parent)
        if par is None or par[1] == "edgardo.captains.captain" or len(archived) == 200:
            continue
        archived.append({"id": wid, "name": name, "archivedAt": str(at), **({"parent": parent} if par[1] != "pi.things.pi" else {})})
    answer = {"sessions": rows, "projects": projects, "archived": archived}
    root = next((wid for wid, (name, kind, parent) in places.items() if kind == "pi.things.pi"), None)
    if root is not None:
        answer["root"] = root
    for (content,) in con.execute('select r.content from chord_documents d join chord_revisions r on r.document_id = d.id where d.kind = ? and d.retired_at is null order by r.seq desc limit 1', ("pi.radius.remote",)):
        try:
            reg = json.loads(content).get("registration") or {}
            if reg.get("server"):
                answer["server"] = reg["server"]
        except Exception:
            pass
    print(json.dumps(answer))
except Exception as e:
    print(json.dumps({"sessions": [], "projects": [], "why": str(e)}))
`;

/** A request that ends with the call it is for. */
function cancel(ctx: Context): { signal?: AbortSignal } {
	return ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal };
}

/** One of the owner's Pis as Radius lists them. */
type ListedPi = { readonly server: string; readonly name?: string; readonly organization: string };

/** The owner's Pis at Radius (`GET /v1/pi/servers?kind=pi`). */
async function listPis(access: RadiusAccessValue, ctx: Context): Promise<readonly ListedPi[]> {
	const token = await access.token(ctx);
	const response = await fetch(`${access.gateway}/v1/pi/servers?kind=pi`, {
		headers: { authorization: `Bearer ${token}` },
		...cancel(ctx),
	});
	if (!response.ok) throw new Error(`Radius answered ${response.status}`);
	const body = (await response.json()) as {
		servers?: { serverId: string; kind?: string; name?: string; organization?: { id: string }; shared?: boolean }[];
	};
	return (body.servers ?? []).flatMap((s) => {
		const org = s.organization?.id;
		if (s.kind !== "pi" || org === undefined) return [];
		if (s.shared !== true && org !== access.organization) return [];
		return [{ server: s.serverId, organization: org, ...(s.name === undefined ? {} : { name: s.name }) }];
	});
}

/** A one-minute address at the Pi `server` names at Radius, landing on the route that signs the owner in there. */
export async function remoteGrant(
	access: RadiusAccessValue | undefined,
	server: string,
	ctx: Context,
): Promise<{ url?: string; why?: string }> {
	if (access === undefined) return { why: "This Pi is not signed in to Radius." };
	const pis = await listPis(access, ctx);
	const found = pis.find((pi) => pi.server === server);
	if (found === undefined)
		return { why: "This machine's Pi is not registered at Radius, or not one you may open here." };
	const token = await access.token(ctx);
	const at = `${access.gateway}/v1/pi/servers/${encodeURIComponent(found.organization)}/${encodeURIComponent(found.server)}/open?path=${encodeURIComponent("/_pi-roam/sign-in/radius/")}`;
	const response = await fetch(at, { method: "POST", headers: { authorization: `Bearer ${token}` }, ...cancel(ctx) });
	if (!response.ok) return { why: `Radius answered ${response.status}` };
	const body = (await response.json()) as { url?: string };
	if (body.url === undefined || !body.url.startsWith("https://")) return { why: "Radius gave no address." };
	return { url: body.url };
}
