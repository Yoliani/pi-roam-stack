// The texts people read, in English and Spanish.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import type { EditKind } from "./contract.ts";
import { checklistPlugin } from "./plugin.ts";

const list = (locale: string, parts: readonly string[]) =>
	new Intl.ListFormat(locale, { type: "conjunction" }).format(parts);

const EDIT_EN: Record<EditKind, (text: string) => string> = {
	added: (text) => `added “${text}”`,
	reworded: (text) => `reworded “${text}”`,
	ticked: (text) => `ticked off “${text}”`,
	unticked: (text) => `set “${text}” back to do`,
	moved: (text) => `moved “${text}”`,
	removed: (text) => `removed “${text}”`,
	ended: () => "ended it",
};
const EDIT_ES: Record<EditKind, (text: string) => string> = {
	added: (text) => `añadió «${text}»`,
	reworded: (text) => `cambió el texto de «${text}»`,
	ticked: (text) => `marcó «${text}»`,
	unticked: (text) => `desmarcó «${text}»`,
	moved: (text) => `movió «${text}»`,
	removed: (text) => `quitó «${text}»`,
	ended: () => "la terminó",
};
/** What the reader did themselves. */
const MINE_ES: Record<EditKind, (text: string) => string> = {
	added: (text) => `añadiste «${text}»`,
	reworded: (text) => `cambiaste el texto de «${text}»`,
	ticked: (text) => `marcaste «${text}»`,
	unticked: (text) => `desmarcaste «${text}»`,
	moved: (text) => `moviste «${text}»`,
	removed: (text) => `quitaste «${text}»`,
	ended: () => "la terminaste",
};

type Shown = readonly { readonly kind: EditKind; readonly text: string }[];

export const messages = checklistPlugin.messages({
	en: {
		title: "Checklist",
		count: (done: number, total: number) => `${formatNumber(done)} of ${formatNumber(total)}`,
		allDone: (total: number) => `${formatNumber(total)} of ${formatNumber(total)} done`,
		endedAt: (done: number, total: number) => `Ended at ${formatNumber(done)} of ${formatNumber(total)}`,
		paused: "Paused",
		waiting: "Waiting for you",
		inProgress: "In progress",
		unfinished: "Not finished",
		isDone: "Done",
		toDo: "To do",
		blocked: "Blocked",
		skipped: "Skipped",
		why: (state: string, reason: string) => `${state}: ${reason}`,
		tick: (text: string) => `Tick off “${text}”`,
		stepText: "Step",
		up: "Move up",
		down: "Move down",
		remove: "Remove",
		add: "Add a step",
		addNow: "Add",
		save: "Save",
		end: "End list",
		earlier: "Earlier lists",
		told: "The agent reads your changes at its next step.",
		readOnly: "You can look, not change: that needs writing in this chat.",
		gone: "This step is no longer there.",
		full: (most: number) => `A list holds ${formatNumber(most)} steps at most.`,
		changedMine: (edits: Shown) =>
			`You changed the checklist: ${list(
				"en",
				edits.map(({ kind, text }) => EDIT_EN[kind](text)),
			)}`,
		changedBy: (name: string, edits: Shown) =>
			`${name} changed the checklist: ${list(
				"en",
				edits.map(({ kind, text }) => EDIT_EN[kind](text)),
			)}`,
		cardSet: (steps: number) => (steps === 1 ? "Listed 1 step" : `Listed ${formatNumber(steps)} steps`),
		cardAdded: (steps: number) => (steps === 1 ? "Added 1 step" : `Added ${formatNumber(steps)} steps`),
		cardDone: (steps: number) => (steps === 1 ? "Finished 1 step" : `Finished ${formatNumber(steps)} steps`),
		cardChanged: "Updated the checklist",
		cardRead: "Read the checklist",
		cardLists: (place: "first" | "later") => `${place === "first" ? "Listed" : "listed"} its steps`,
		cardCount: (place: "first" | "later") => `${place === "first" ? "Updated" : "updated"} the checklist`,
		toolsNote: "Agents list the steps of longer work and keep the list current. It shows above the message box.",
		toolsHidden: "Disabled here: agents here and below keep no checklist.",
		keep: "Keep a checklist",
	},
	es: {
		title: "Lista de pasos",
		count: (done, total) => `${formatNumber(done)} de ${formatNumber(total)}`,
		allDone: (total) => `${formatNumber(total)} de ${formatNumber(total)} hechos`,
		endedAt: (done, total) => `Terminada con ${formatNumber(done)} de ${formatNumber(total)}`,
		paused: "En pausa",
		waiting: "Te espera",
		inProgress: "En curso",
		unfinished: "Sin terminar",
		isDone: "Hecho",
		toDo: "Pendiente",
		blocked: "Bloqueado",
		skipped: "Omitido",
		why: (state, reason) => `${state}: ${reason}`,
		tick: (text) => `Marcar «${text}»`,
		stepText: "Paso",
		up: "Subir",
		down: "Bajar",
		remove: "Quitar",
		add: "Añadir un paso",
		addNow: "Añadir",
		save: "Guardar",
		end: "Terminar lista",
		earlier: "Listas anteriores",
		told: "El agente lee tus cambios en su próximo paso.",
		readOnly: "Puedes mirar, pero no cambiar: hace falta poder escribir en este chat.",
		gone: "Este paso ya no está.",
		full: (most) => `Una lista tiene como máximo ${formatNumber(most)} pasos.`,
		changedMine: (edits) =>
			`En la lista ${list(
				"es",
				edits.map(({ kind, text }) => MINE_ES[kind](text)),
			)}`,
		changedBy: (name, edits) =>
			`En la lista, ${name} ${list(
				"es",
				edits.map(({ kind, text }) => EDIT_ES[kind](text)),
			)}`,
		cardSet: (steps) => (steps === 1 ? "Anotó 1 paso" : `Anotó ${formatNumber(steps)} pasos`),
		cardAdded: (steps) => (steps === 1 ? "Añadió 1 paso" : `Añadió ${formatNumber(steps)} pasos`),
		cardDone: (steps) => (steps === 1 ? "Terminó 1 paso" : `Terminó ${formatNumber(steps)} pasos`),
		cardChanged: "Actualizó la lista de pasos",
		cardRead: "Leyó la lista de pasos",
		cardLists: (place) => `${place === "first" ? "Anotó" : "anotó"} sus pasos`,
		cardCount: (place) => `${place === "first" ? "Actualizó" : "actualizó"} la lista de pasos`,
		toolsNote:
			"Los agentes anotan los pasos de un trabajo largo y los mantienen al día. La lista se ve sobre el cuadro de mensaje.",
		toolsHidden: "Desactivado aquí: los agentes de aquí y de más abajo no llevan una lista de pasos.",
		keep: "Llevar una lista de pasos",
	},
});
