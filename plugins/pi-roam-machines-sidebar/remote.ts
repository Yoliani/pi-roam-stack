// The other machines' Pis as the sidebar reads them: for one machine, the sessions and projects of the Pi running on it.
// Owner only (it reads through the owner's machines).

import { arr, method, nul, obj, oneOf, opt, Server, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { machinesPlugin } from "./plugin.ts";

/** A session of the Pi running on another machine. */
export const RemoteSession = obj({
	id: str(),
	name: str(),
	parent: opt(str()),
	touchedAt: opt(str()),
	/** What its agent is at, if anything: at work, or its last run failed. */
	status: opt(oneOf("working", "failed")),
});
export type RemoteSession = {
	id: string;
	name: string;
	parent?: string | undefined;
	touchedAt?: string | undefined;
	status?: "working" | "failed" | undefined;
};

/** An archived session of the Pi running on another machine, which a restore there brings back. */
export const RemoteArchived = obj({ id: str(), name: str(), parent: opt(str()), archivedAt: str() });
export type RemoteArchived = { id: string; name: string; parent?: string | undefined; archivedAt: string };

/** A project of the Pi running on another machine. */
export const RemoteProject = obj({
	id: str(),
	name: str(),
	/** Where its new sessions work, if that is a folder. */
	folder: opt(str()),
	/** That folder's git remote (`repoOf`). */
	repo: opt(str()),
	/** The project it is a sub-project of. */
	parent: opt(str()),
});
export type RemoteProject = {
	id: string;
	name: string;
	folder?: string | undefined;
	repo?: string | undefined;
	parent?: string | undefined;
};

/** What a machine's Pi answered: its sessions, or why they can't be read. */
export const RemoteAnswer = obj({
	sessions: arr(RemoteSession),
	projects: arr(RemoteProject),
	/** The newest archived first, as many as `remote-server.ts` reads. */
	archived: opt(arr(RemoteArchived)),
	server: opt(str()),
	/** That Pi's root, where a session in no project is made. */
	root: opt(str()),
	why: opt(str()),
});
export type RemoteAnswer = {
	sessions: RemoteSession[];
	projects: RemoteProject[];
	archived?: RemoteArchived[] | undefined;
	server?: string | undefined;
	root?: string | undefined;
	why?: string | undefined;
};

/** One machine's Pi, read through this Pi's server. */
export const RemoteSessions = machinesPlugin.remote("remote-sessions", {
	version: 2,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The sessions of the Pi running on `machine`, read fresh. */
		list: method(obj({}), RemoteAnswer),
		/** What it had when it was last read; `null`: never read. */
		last: method(obj({}), union([RemoteAnswer, nul()])),
	},
});
