// The texts people read.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import type { GoalStatus, StepKind } from "./contract.ts";
import { captainsPlugin } from "./plugin.ts";

const CENTS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
const SHARE: Intl.NumberFormatOptions = { style: "percent", maximumFractionDigits: 0 };
const EXACT: Intl.NumberFormatOptions = { maximumSignificantDigits: 12 };

/** Dollars to the cent; an amount below one says so, not "$0.00". */
const money = (dollars: number) =>
	dollars > 0 && dollars < 0.005 ? `< ${formatNumber(0.01, CENTS)}` : formatNumber(dollars, CENTS);
const exact = (value: number) => formatNumber(value, EXACT);
const withUnit = (value: number, unit: string) => (unit === "" ? exact(value) : `${exact(value)} ${unit}`);

type FieldName = "title" | "baseline" | "target" | "unit" | "parts" | "proof" | "crew" | "budget";

const FIELDS_EN: Record<FieldName, string> = {
	title: "What is to be reached",
	baseline: "Baseline",
	target: "Target",
	unit: "Unit",
	parts: "Parts to do",
	proof: "How each step is checked",
	crew: "Crew at work at once",
	budget: "Budget in dollars",
};
const FIELDS_ES: Record<FieldName, string> = {
	title: "Qué se quiere lograr",
	baseline: "Valor inicial",
	target: "Meta",
	unit: "Unidad",
	parts: "Partes por hacer",
	proof: "Cómo se comprueba cada paso",
	crew: "Tripulación trabajando a la vez",
	budget: "Presupuesto en dólares",
};
const WRONG_EN: Record<FieldName, string> = {
	title: "Say it in 1 to 500 characters.",
	baseline: "Enter a number, like 1200 or 0.5.",
	target: "Enter a number other than the baseline.",
	unit: "At most 40 characters.",
	parts: "Enter a whole number, or leave it empty.",
	proof: "Say it in 1 to 4,000 characters.",
	crew: "Enter a whole number from 1 to 20.",
	budget: "Enter an amount like 25 or 2.50, or leave it empty.",
};
const WRONG_ES: Record<FieldName, string> = {
	title: "Dilo en 1 a 500 caracteres.",
	baseline: "Escribe un número, como 1200 o 0.5.",
	target: "Escribe un número distinto del valor inicial.",
	unit: "Como máximo 40 caracteres.",
	parts: "Escribe un número entero o déjalo vacío.",
	proof: "Dilo en 1 a 4.000 caracteres.",
	crew: "Escribe un número entero de 1 a 20.",
	budget: "Escribe una cantidad como 25 o 2.50, o déjalo vacío.",
};
const STATUS_EN: Record<GoalStatus, string> = {
	proposed: "proposed",
	active: "at work",
	paused: "paused",
	ended: "ended",
	declined: "declined",
};
const STATUS_ES: Record<GoalStatus, string> = {
	proposed: "propuesto",
	active: "en marcha",
	paused: "en pausa",
	ended: "terminado",
	declined: "rechazado",
};
const STEPS_EN: Record<StepKind, string> = {
	progress: "Progress",
	approved: "Approved",
	changed: "Changed",
	paused: "Paused",
	resumed: "Resumed",
	ended: "Ended",
	declined: "Declined",
};
const STEPS_ES: Record<StepKind, string> = {
	progress: "Avance",
	approved: "Aprobado",
	changed: "Cambiado",
	paused: "En pausa",
	resumed: "Reanudado",
	ended: "Terminado",
	declined: "Rechazado",
};

const FACES_EN = [
	"Bear",
	"Orange cat",
	"Fox",
	"Penguin on yellow",
	"Frog",
	"Rabbit",
	"Grey cat with sunglasses",
	"White bear with an eye patch",
	"Frog with sunglasses",
	"Grey fox with an eye patch",
	"Brown rabbit with sunglasses",
	"Penguin on pink",
];
const FACES_ES = [
	"Oso",
	"Gato naranja",
	"Zorro",
	"Pingüino sobre amarillo",
	"Rana",
	"Conejo",
	"Gato gris con gafas de sol",
	"Oso blanco con un parche en el ojo",
	"Rana con gafas de sol",
	"Zorro gris con un parche en el ojo",
	"Conejo marrón con gafas de sol",
	"Pingüino sobre rosa",
];

/** A pack of the Winkfold library by its own name, the same in every language. */
const packName = (pack: string) => pack.charAt(0).toUpperCase() + pack.slice(1);

export const messages = captainsPlugin.messages({
	en: {
		captain: "Captain",
		captains: "Captains",
		crew: "Crew",
		newCaptain: "New captain",
		tickRead: "See the crew",
		tickWork: "Direct the crew, or report to its captain",
		tickEdit: "Decide its goals, change the captain's face and crew limit, or start it a new chat",
		goalChanged: "This goal changed meanwhile. Look at it again.",
		face: "Face",
		changeFace: "Change its face",
		/** Drawn face `index`, by what it shows (`FACES` in faces.ts). */
		drawnFace: (index: number) => FACES_EN[index] ?? "",
		ownPicture: "Your picture",
		upload: "Upload a picture…",
		faceSets: "Sets of faces",
		animals: "Animals",
		pack: packName,
		notAPicture: "That file is not a picture this browser can read.",
		moreDocuments: "More documents",
		showCrew: (name: string) => `Show ${name}'s crew`,
		hideCrew: (name: string) => `Hide ${name}'s crew`,
		worksIn: "Runs on",
		purpose: "What is it for?",
		purposeHint: "It starts on this right away. Leave it empty to tell it in the chat.",
		noMachine: "There is no machine to work on here: pick one.",
		starting: "Starting this captain…",
		chatArchived:
			"This captain's chat is archived. Until you restore it, the captain rests and its crew's reports are kept for it.",
		restoreChat: "Restore its chat",
		noChat:
			"This captain's chat was deleted or moved away. It keeps its crew and documents, and a new chat gets its crew's reports since.",
		newChat: "Start a new chat",
		hasChat: "This captain already has its chat.",
		noCrew: "No crew yet",
		waiting: "Waits for your answer",
		notRead: "Couldn't read what waits for you.",
		retry: "Try again",
		needsYou: "Needs you",
		messageTo: (name: string) => `Message ${name}…`,
		more: "More",
		done: (count: string) => `${count} done`,
		restores: "Archived. Press to restore and open it.",
		noModel: "Choose a model.",
		working: (count: number) => `${count} working`,
		crewLimit: "Crew limit",
		crewSpent: (dollars: number) => `Crew spent ${money(dollars)}`,
		goal: "Goal",
		goals: "Goals",
		goalAt: (share: number) => `Goal ${formatNumber(share, SHARE)}`,
		goalToApprove: "Goal to approve",
		goalPaused: "Goal paused",
		goalReached: "Goal reached",
		goalPill: (title: string) => `Goal to approve: ${title}`,
		goalProposed: "Proposed goal",
		goalsBefore: "Earlier goals",
		noGoal: "No goal is open. Ask the captain in its chat for one: it proposes it, and you approve it here.",
		goalField: (name: FieldName) => FIELDS_EN[name],
		goalWrong: (name: FieldName) => WRONG_EN[name],
		goalCrewHint: (most: number) => `1 to ${most}`,
		goalNoBudget: "Empty: no budget",
		goalNoParts: "Empty: none to count",
		goalNote: "A word to the captain (optional)",
		goalRaises: (now: number, next: number) => `This raises the crew limit from ${now} to ${next}.`,
		goalKeeps: (now: number) => `The crew limit stays at ${now}.`,
		goalReplaces: (title: string) => `Approving it ends the goal at work: ${title}`,
		goalApprove: "Approve",
		goalDecline: "Decline",
		goalPause: "Pause",
		goalResume: "Resume",
		goalChange: "Change…",
		goalSave: "Save",
		goalCancel: "Cancel",
		goalEnd: "End goal",
		goalEndAsk: "End this goal?",
		goalEndWhat: "The captain starts nothing more for it. Sessions at work go on until it stops them.",
		goalPausedWhat: "Paused: no new sessions start until you resume or end the goal. Those at work go on.",
		goalMoney: money,
		goalBudget: (dollars: number, budget: number) =>
			`Goal budget: ${money(dollars)} of ${money(budget)} spent. The captain's own chat isn't counted.`,
		budgetCounts:
			"A budget holds new sessions back; it doesn't stop work under way. The captain's own chat isn't counted, nor is work on a model without a price.",
		budgetModelFree: (model: string) =>
			`The crew's default model, ${model}, has no price in Pi. This budget won't count or stop its work.`,
		budgetModelUnknown:
			"The price of the crew's default model can't be read here. If it has none in Pi, this budget won't count or stop its work.",
		budgetWorkFree: "Part of the crew's work so far has no price in Pi. This budget won't count or stop such work.",
		budgetGoalFree: "Part of this goal's work has no price in Pi. This budget doesn't count or stop it.",
		goalReachedWhat: "The captain says it is reached. Check it, then end the goal.",
		goalStatus: (status: GoalStatus) => STATUS_EN[status],
		goalNumber: (value: number, from: number, to: number, unit: string) =>
			`${withUnit(value, unit)} now, from ${exact(from)} to ${withUnit(to, unit)}`,
		goalValue: withUnit,
		goalParts: (done: number, parts: number) => `${exact(done)} of ${exact(parts)} parts done`,
		goalDone: (done: number, parts: number) => `${exact(done)} of ${exact(parts)}`,
		goalSpent: (dollars: number) => `Its crew spent ${money(dollars)} on it`,
		goalSpentOf: (dollars: number, budget: number) => `${money(dollars)} of ${money(budget)} spent`,
		goalSpentWhat: "The budget is spent: no more sessions start until you raise it. Those at work go on.",
		unpricedWhat: "Part of the crew's work has no price in Pi, so it isn't in the sum.",
		goalMet: "Reached",
		goalHistory: "History",
		goalStep: (kind: StepKind) => STEPS_EN[kind],
		goalEvidence: (words: string) => `Evidence: ${words}`,
	},
	es: {
		captain: "Capitán",
		captains: "Capitanes",
		crew: "Tripulación",
		newCaptain: "Nuevo capitán",
		tickRead: "Ver la tripulación",
		tickWork: "Dirigir la tripulación o informar a su capitán",
		tickEdit:
			"Decidir sus objetivos, cambiar la cara y el límite de tripulación del capitán, o iniciarle un chat nuevo",
		goalChanged: "Este objetivo cambió mientras tanto. Míralo de nuevo.",
		face: "Cara",
		changeFace: "Cambiar su cara",
		drawnFace: (index: number) => FACES_ES[index] ?? "",
		ownPicture: "Tu imagen",
		upload: "Subir una imagen…",
		faceSets: "Grupos de caras",
		animals: "Animales",
		pack: packName,
		notAPicture: "Ese archivo no es una imagen que este navegador pueda leer.",
		moreDocuments: "Más documentos",
		showCrew: (name: string) => `Mostrar la tripulación de ${name}`,
		hideCrew: (name: string) => `Ocultar la tripulación de ${name}`,
		worksIn: "Se ejecuta en",
		purpose: "¿Para qué es?",
		purposeHint: "Empieza con esto enseguida. Déjalo vacío para decírselo en el chat.",
		noMachine: "Aquí no hay ninguna máquina donde trabajar: elige una.",
		starting: "Iniciando este capitán…",
		chatArchived:
			"El chat de este capitán está archivado. Hasta que lo restaures, el capitán descansa y se le guardan los informes de su tripulación.",
		restoreChat: "Restaurar su chat",
		noChat:
			"El chat de este capitán se eliminó o se movió. Conserva su tripulación y sus documentos, y un chat nuevo recibe los informes que llegaron desde entonces.",
		newChat: "Iniciar un chat nuevo",
		hasChat: "Este capitán ya tiene su chat.",
		noCrew: "Aún no hay tripulación",
		waiting: "Espera tu respuesta",
		notRead: "No se pudo leer lo que espera tu respuesta.",
		retry: "Reintentar",
		needsYou: "Te necesita",
		messageTo: (name: string) => `Mensaje para ${name}…`,
		more: "Más",
		done: (count: string) => `${count} terminadas`,
		restores: "Archivada. Pulsa para restaurarla y abrirla.",
		noModel: "Elige un modelo.",
		working: (count: number) => `${count} trabajando`,
		crewLimit: "Límite de tripulación",
		crewSpent: (dollars: number) => `La tripulación gastó ${money(dollars)}`,
		goal: "Objetivo",
		goals: "Objetivos",
		goalAt: (share: number) => `Objetivo ${formatNumber(share, SHARE)}`,
		goalToApprove: "Objetivo por aprobar",
		goalPaused: "Objetivo en pausa",
		goalReached: "Objetivo logrado",
		goalPill: (title: string) => `Objetivo por aprobar: ${title}`,
		goalProposed: "Objetivo propuesto",
		goalsBefore: "Objetivos anteriores",
		noGoal: "No hay ningún objetivo abierto. Pídele uno al capitán en su chat: él lo propone y tú lo apruebas aquí.",
		goalField: (name: FieldName) => FIELDS_ES[name],
		goalWrong: (name: FieldName) => WRONG_ES[name],
		goalCrewHint: (most: number) => `De 1 a ${most}`,
		goalNoBudget: "Vacío: sin presupuesto",
		goalNoParts: "Vacío: nada que contar",
		goalNote: "Unas palabras para el capitán (opcional)",
		goalRaises: (now: number, next: number) => `Esto sube el límite de tripulación de ${now} a ${next}.`,
		goalKeeps: (now: number) => `El límite de tripulación sigue en ${now}.`,
		goalReplaces: (title: string) => `Al aprobarlo termina el objetivo en marcha: ${title}`,
		goalApprove: "Aprobar",
		goalDecline: "Rechazar",
		goalPause: "Pausar",
		goalResume: "Reanudar",
		goalChange: "Cambiar…",
		goalSave: "Guardar",
		goalCancel: "Cancelar",
		goalEnd: "Terminar objetivo",
		goalEndAsk: "¿Terminar este objetivo?",
		goalEndWhat: "El capitán no inicia nada más para él. Las sesiones que trabajan siguen hasta que las detenga.",
		goalPausedWhat:
			"En pausa: no se inician sesiones nuevas hasta que reanudes o termines el objetivo. Las que trabajan siguen.",
		goalMoney: money,
		goalBudget: (dollars: number, budget: number) =>
			`Presupuesto del objetivo: ${money(dollars)} de ${money(budget)} gastados. El chat del capitán no se cuenta.`,
		budgetCounts:
			"Un presupuesto frena sesiones nuevas; no detiene el trabajo en marcha. El chat del capitán no se cuenta, ni el trabajo con un modelo sin precio.",
		budgetModelFree: (model: string) =>
			`El modelo por defecto de la tripulación, ${model}, no tiene precio en Pi. Este presupuesto no contará ni detendrá su trabajo.`,
		budgetModelUnknown:
			"Aquí no se puede leer el precio del modelo por defecto de la tripulación. Si no tiene precio en Pi, este presupuesto no contará ni detendrá su trabajo.",
		budgetWorkFree:
			"Parte del trabajo de la tripulación hasta ahora no tiene precio en Pi. Este presupuesto no contará ni detendrá ese trabajo.",
		budgetGoalFree:
			"Parte del trabajo de este objetivo no tiene precio en Pi. Este presupuesto no lo cuenta ni lo detiene.",
		goalReachedWhat: "El capitán dice que está logrado. Compruébalo y termina el objetivo.",
		goalStatus: (status: GoalStatus) => STATUS_ES[status],
		goalNumber: (value: number, from: number, to: number, unit: string) =>
			`${withUnit(value, unit)} ahora, de ${exact(from)} a ${withUnit(to, unit)}`,
		goalValue: withUnit,
		goalParts: (done: number, parts: number) => `${exact(done)} de ${exact(parts)} partes hechas`,
		goalDone: (done: number, parts: number) => `${exact(done)} de ${exact(parts)}`,
		goalSpent: (dollars: number) => `Su tripulación gastó ${money(dollars)} en él`,
		goalSpentOf: (dollars: number, budget: number) => `${money(dollars)} de ${money(budget)} gastados`,
		goalSpentWhat:
			"El presupuesto está gastado: no se inician más sesiones hasta que lo subas. Las que trabajan siguen.",
		unpricedWhat: "Parte del trabajo de la tripulación no tiene precio en Pi: no está en la suma.",
		goalMet: "Logrado",
		goalHistory: "Historial",
		goalStep: (kind: StepKind) => STEPS_ES[kind],
		goalEvidence: (words: string) => `Prueba: ${words}`,
	},
});
