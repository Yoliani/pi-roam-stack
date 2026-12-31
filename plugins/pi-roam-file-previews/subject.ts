// What a file's mention names. Pi's file mention is of the type `pi.files.file`: a machine and a full path on it. A
// folder's label ends in a slash.

import type { MachineId } from "@earendil-works/pi-roam/v1/environments";

export const FILE_MENTION = "pi.files.file";

export type FileSubject = { readonly machine: MachineId; readonly path: string };
export type FileMention = { readonly subject: FileSubject; readonly label: string };

/** `mention` as a file's; none for another type, a folder, or a subject of a shape this version doesn't know. */
export function fileOf(mention: {
	readonly type: string;
	readonly subject: unknown;
	readonly label: string;
}): FileMention | undefined {
	const { type, subject, label } = mention;
	if (type !== FILE_MENTION || label.endsWith("/") || typeof subject !== "object" || subject === null)
		return undefined;
	const { machine, path } = subject as { readonly machine?: unknown; readonly path?: unknown };
	if (typeof machine !== "string" || typeof path !== "string") return undefined;
	return { subject: { machine: machine as MachineId, path }, label };
}

export const keyOf = ({ machine, path }: FileSubject): string => `${machine} ${path}`;

/** The name to show: a label may be a path. */
export const nameOf = (label: string): string =>
	label.slice(Math.max(label.lastIndexOf("/"), label.lastIndexOf("\\")) + 1);
