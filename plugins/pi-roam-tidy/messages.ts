// The texts people read, in English and Spanish.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import type { By } from "./own.ts";
import { tidyPlugin } from "./plugin.ts";
import type { Reason } from "./reasons.ts";

const AT: Intl.DateTimeFormatOptions = {
	weekday: "short",
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
};

const WHY_EN: Record<Reason, string> = {
	working: "Working or queued",
	crew: "A captain's",
	denied: "You may not archive it",
	kept: "You keep it",
	asks: "Waits for an answer",
	failed: "Failed",
	unseen: "New answer",
	pinned: "Pinned",
	snoozed: "Snoozed",
	back: "Back from snooze, not opened yet",
	snoozeUnsure: "Can't tell if you snoozed it",
	open: "Open now",
	wakes: "Something wakes it later",
	terminal: "Used a terminal",
	handed: "Holds another agent's work",
	question: "Ends with a question",
	unsure: "Can't tell if something runs or wakes it",
	recent: "Something new just now",
};
const WHY_ES: Record<Reason, string> = {
	working: "Trabajando o en cola",
	crew: "De un capitán",
	denied: "No puedes archivarla",
	kept: "La conservas",
	asks: "Espera una respuesta",
	failed: "Falló",
	unseen: "Respuesta nueva",
	pinned: "Fijada",
	snoozed: "Pospuesta",
	back: "De vuelta, aún sin abrir",
	snoozeUnsure: "No se sabe si la pospusiste",
	open: "Abierta ahora",
	wakes: "Algo la despertará",
	terminal: "Usó un terminal",
	handed: "Tiene trabajo de otro agente",
	question: "Termina con una pregunta",
	unsure: "No se sabe si algo la usa o despierta",
	recent: "Algo nuevo ahora mismo",
};
const BY_EN: Record<By, string> = { hand: "by you", rule: "by your rule", agent: "proposed by an agent" };
const BY_ES: Record<By, string> = { hand: "por ti", rule: "por tu regla", agent: "propuesta por un agente" };
const TOOLS_EN: Record<string, string> = { list: "See which look finished", propose: "Propose some to a person" };
const TOOLS_ES: Record<string, string> = {
	list: "Ver cuáles parecen terminadas",
	propose: "Proponer algunas a una persona",
};

const n = formatNumber;
const sessionsEn = (count: number) => (count === 1 ? "1 session" : `${n(count)} sessions`);
const sessionsEs = (count: number) => (count === 1 ? "1 sesión" : `${n(count)} sesiones`);
const daysEn = (count: number) => (count === 1 ? "1 day" : `${n(count)} days`);
const daysEs = (count: number) => (count === 1 ? "1 día" : `${n(count)} días`);

export const messages = tidyPlugin.messages({
	en: {
		title: "Finished sessions",
		tickOpen: "Open",

		// The sidebar.
		done: (count: string) => `${count} done`,
		restores: "Restore and open",
		all: "Rule and history",
		archiveMenu: "Archive finished sessions…",
		keep: "Keep: never archive",
		unkeep: "Stop keeping",

		// The list before archiving.
		listTitle: "Archive finished sessions",
		listIntro: "They leave the sidebar and keep everything. You can restore them.",
		rest: "At rest for",
		restAny: "Any time",
		restDays: daysEn,
		finished: "Finished",
		look: "Look first",
		stays: "These stay",
		lookNote: "Tick one to archive it all the same.",
		staysNote: "Can't be archived from here.",
		chooseAll: "Choose all",
		chooseNone: "Choose none",
		archive: (count: number) => (count === 0 ? "Archive" : `Archive ${n(count)}`),
		none: "Nothing to archive here",
		noneYet: "No finished session has rested that long.",
		moreThere: "Only the ones longest at rest show. Archive these, then look again.",
		unsureOf: (names: string) =>
			`${names} on this Pi is too old to say which sessions it wakes. Update it, or check for yourself.`,
		why: (why: string) => WHY_EN[why as Reason] ?? why,
		snoozedUntil: (at: number) => `Snoozed until ${at === 0 ? "it needs you" : formatTime(at, AT)}`,
		busy: "Another list is still being archived. Wait until it is done.",
		archiving: (looked: number, total: number) => `Archiving… ${n(looked)} of ${n(total)}`,
		archivingNote: "Each is looked at once more first. You can close this.",
		archived: (count: number) => `${sessionsEn(count)} archived`,
		left: (count: number) => (count === 1 ? "1 stayed" : `${n(count)} stayed`),
		leftFailed: "Pi could not archive it",
		undo: "Undo",
		undone: (count: number) => `${sessionsEn(count)} restored`,
		refused: (count: number) => (count === 1 ? "1 could not be restored" : `${n(count)} could not be restored`),
		close: "Done",
		hide: "Close",
		cancel: "Cancel",
		again: "Look again",

		// The rule.
		ruleTitle: "Automatic archiving",
		ruleOff: "Off. Sessions you finished stay in the sidebar until you archive them.",
		ruleOn: (days: number) => `On: after ${daysEn(days)} without anything new`,
		ruleWhat:
			"Only what is plainly finished. One that works, waits, failed, is pinned, kept, snoozed, open, has an answer you haven't seen, or that something will wake, always stays.",
		days: "Days without anything new",
		badDays: "Give a whole number from 1 to 365.",
		where: "Where",
		everywhere: "All my projects",
		chosen: "Chosen projects",
		pickOne: "Choose at least one project.",
		unknownPlace: "a place you can't see",
		preview: "See what it would archive now",
		wouldGo: (count: number) =>
			count === 0 ? "Nothing would be archived now" : `${sessionsEn(count)} would be archived now`,
		wouldStay: "Just as old, but these stay",
		turnOn: "Turn on",
		save: "Save",
		change: "Change",
		turnOff: "Turn off",
		lastLook: (at: number, count: number) =>
			`Last look ${formatTime(at, AT)}: ${count === 0 ? "nothing to archive" : `${sessionsEn(count)} archived`}`,
		firstLook: "It looks for the first time in a moment, then every hour.",
		trouble: (why: string): string =>
			why === "unsure"
				? "It archives nothing for now: Automations on this Pi is too old to say which sessions it wakes. Update it."
				: why === "snoozes"
					? "It archives nothing for now: it can't read which sessions you snoozed in the Machines sidebar. It tries again within the hour."
					: "The last look failed. It tries again within the hour.",

		// The history.
		history: "History",
		noHistory: "Nothing archived yet.",
		archiveNow: "Archive finished sessions…",
		by: (by: string) => BY_EN[by as By] ?? by,
		at: (at: number) => formatTime(at, AT),
		idle: (days: number) => (days < 1 ? "at rest for less than a day" : `at rest for ${daysEn(days)}`),
		restore: "Restore",
		restoreAll: (count: number) => `Restore all ${n(count)}`,
		restored: "Restored",
		more: "Show more",
		open: "Open",

		// An agent's proposal.
		proposalTitle: "Archive finished sessions?",
		proposalGone: "None of these is here any more.",
		proposalDone: (archived: number, left: number) =>
			left === 0 ? `${sessionsEn(archived)} archived` : `${sessionsEn(archived)} archived, ${n(left)} stayed`,
		decline: "Keep them all",
		cantAnswer: "Someone else decides about this.",

		toolsTitle: "Tidy",
		toolsNote: "Agents can propose sessions to archive. A person chooses, and nothing is archived before.",
		toolsHidden: "Disabled here: agents here and below propose nothing to archive.",
		tool: (name: string) => TOOLS_EN[name] ?? name,
	},
	es: {
		title: "Sesiones terminadas",
		tickOpen: "Abrir",

		done: (count: string) => `${count} terminadas`,
		restores: "Restaurar y abrir",
		all: "Regla e historial",
		archiveMenu: "Archivar sesiones terminadas…",
		keep: "Conservar: no archivar nunca",
		unkeep: "Dejar de conservar",

		listTitle: "Archivar sesiones terminadas",
		listIntro: "Salen de la barra lateral y lo guardan todo. Puedes restaurarlas.",
		rest: "Sin novedades desde hace",
		restAny: "Cualquiera",
		restDays: daysEs,
		finished: "Terminadas",
		look: "Míralas antes",
		stays: "Se quedan",
		lookNote: "Marca una para archivarla igualmente.",
		staysNote: "No se pueden archivar desde aquí.",
		chooseAll: "Elegir todas",
		chooseNone: "No elegir ninguna",
		archive: (count: number) => (count === 0 ? "Archivar" : `Archivar ${n(count)}`),
		none: "Aquí no hay nada que archivar",
		noneYet: "Ninguna sesión terminada lleva tanto tiempo sin novedades.",
		moreThere: "Solo se ven las que llevan más tiempo sin novedades. Archívalas y vuelve a mirar.",
		unsureOf: (names: string) =>
			`${names} en este Pi es una versión antigua que no dice qué sesiones despierta. Actualízala o compruébalo tú.`,
		why: (why: string) => WHY_ES[why as Reason] ?? why,
		snoozedUntil: (at: number) => `Pospuesta hasta ${at === 0 ? "que te necesite" : formatTime(at, AT)}`,
		busy: "Aún se está archivando otra lista. Espera a que termine.",
		archiving: (looked: number, total: number) => `Archivando… ${n(looked)} de ${n(total)}`,
		archivingNote: "Antes se mira cada una otra vez. Puedes cerrar esto.",
		archived: (count: number) => (count === 1 ? "1 sesión archivada" : `${n(count)} sesiones archivadas`),
		left: (count: number) => (count === 1 ? "1 se quedó" : `${n(count)} se quedaron`),
		leftFailed: "Pi no pudo archivarla",
		undo: "Deshacer",
		undone: (count: number) => (count === 1 ? "1 sesión restaurada" : `${n(count)} sesiones restauradas`),
		refused: (count: number) => (count === 1 ? "1 no se pudo restaurar" : `${n(count)} no se pudieron restaurar`),
		close: "Listo",
		hide: "Cerrar",
		cancel: "Cancelar",
		again: "Mirar otra vez",

		ruleTitle: "Archivado automático",
		ruleOff: "Desactivado. Las sesiones terminadas siguen en la barra lateral hasta que las archives.",
		ruleOn: (days: number) => `Activado: tras ${daysEs(days)} sin novedades`,
		ruleWhat:
			"Solo lo que está claramente terminado. Se queda siempre la que trabaja, espera, falló, está fijada, conservada, pospuesta o abierta, tiene una respuesta que no has visto, o algo la despertará.",
		days: "Días sin novedades",
		badDays: "Escribe un número entero del 1 al 365.",
		where: "Dónde",
		everywhere: "Todos mis proyectos",
		chosen: "Proyectos elegidos",
		pickOne: "Elige al menos un proyecto.",
		unknownPlace: "un lugar que no puedes ver",
		preview: "Ver qué archivaría ahora",
		wouldGo: (count: number) =>
			count === 0 ? "Ahora no se archivaría nada" : `Ahora se archivarían ${sessionsEs(count)}`,
		wouldStay: "Igual de antiguas, pero se quedan",
		turnOn: "Activar",
		save: "Guardar",
		change: "Cambiar",
		turnOff: "Desactivar",
		lastLook: (at: number, count: number) =>
			`Última revisión ${formatTime(at, AT)}: ${count === 0 ? "nada que archivar" : count === 1 ? "1 sesión archivada" : `${n(count)} sesiones archivadas`}`,
		firstLook: "Mira por primera vez en un momento, y después cada hora.",
		trouble: (why: string): string =>
			why === "unsure"
				? "Por ahora no archiva nada: Automations en este Pi es una versión antigua que no dice qué sesiones despierta. Actualízala."
				: why === "snoozes"
					? "Por ahora no archiva nada: no puede leer qué sesiones pospusiste en Machines sidebar. Lo intenta otra vez en menos de una hora."
					: "La última revisión falló. Lo intenta otra vez en menos de una hora.",

		history: "Historial",
		noHistory: "Aún no se ha archivado nada.",
		archiveNow: "Archivar sesiones terminadas…",
		by: (by: string) => BY_ES[by as By] ?? by,
		at: (at: number) => formatTime(at, AT),
		idle: (days: number) =>
			days < 1 ? "sin novedades desde hace menos de un día" : `sin novedades desde hacía ${daysEs(days)}`,
		restore: "Restaurar",
		restoreAll: (count: number) => `Restaurar las ${n(count)}`,
		restored: "Restaurada",
		more: "Mostrar más",
		open: "Abrir",

		proposalTitle: "¿Archivar sesiones terminadas?",
		proposalGone: "Ninguna de estas sigue aquí.",
		proposalDone: (archived: number, left: number) => {
			const done = archived === 1 ? "1 sesión archivada" : `${n(archived)} sesiones archivadas`;
			return left === 0 ? done : `${done}, ${left === 1 ? "1 se quedó" : `${n(left)} se quedaron`}`;
		},
		decline: "Conservarlas todas",
		cantAnswer: "Esto lo decide otra persona.",

		toolsTitle: "Orden",
		toolsNote: "Los agentes pueden proponer sesiones para archivar. Una persona elige, y antes no se archiva nada.",
		toolsHidden: "Desactivado aquí: los agentes de aquí hacia abajo no proponen nada para archivar.",
		tool: (name: string) => TOOLS_ES[name] ?? name,
	},
});
