// What a file's mention names. Pi's file mention is of the type `pi.files.file`: a machine and a full path on it. A
// folder's label ends in a slash.

import type { MachineId } from "@earendil-works/pi-roam/v1/environments";

export const FILE_MENTION = "pi.files.file";

export type FileSubject = { readonly machine: MachineId; readonly path: string };

import { lookOf } from "./kinds.ts";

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

/**
 * Whether the person attached `file` (picked, pasted, dropped) rather than named it with `@`. Pi's `Files.attach` lands
 * an attached file under a name of its own, `<8 hex>-<name>`, and its mention's label says the person's name for it.
 * Every other mention's label ends with the name the file has on its machine. So the two are compared, in what the
 * message itself keeps: it holds in a sent message, after a reload, and wherever the uploads folder is.
 */
export function isAttached({ subject, label }: FileMention): boolean {
	const stored = nameOf(subject.path);
	const name = /^[0-9a-f]{8}-(.+)$/su.exec(stored)?.[1];
	if (name === undefined) return false;
	if (name === label) return true;
	// Pi cuts the end of a name too long for the machine (255 bytes), before its extension.
	if (new TextEncoder().encode(stored).length < 250) return false;
	const dot = name.lastIndexOf(".");
	return dot > 0 ? label.startsWith(name.slice(0, dot)) && label.endsWith(name.slice(dot)) : label.startsWith(name);
}

/** Whether `file` gets a preview: any the person attached; of those only named, pictures and videos. */
export function isPreviewed(file: FileMention): boolean {
	const look = lookOf(nameOf(file.label));
	return look === "picture" || look === "video" || isAttached(file);
}

export const keyOf = ({ machine, path }: FileSubject): string => `${machine} ${path}`;

/** The name to show: a label may be a path. */
export const nameOf = (label: string): string =>
	label.slice(Math.max(label.lastIndexOf("/"), label.lastIndexOf("\\")) + 1);
