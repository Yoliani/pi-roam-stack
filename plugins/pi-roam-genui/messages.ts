// The plugin's texts people read. What agents read is in `worker.ts` and `spec.ts`, in English.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { genuiPlugin } from "./plugin.ts";

/** A value with its unit; a currency's sign goes before it. */
function sum(value: number, unit: string): string {
	const tiny = value !== 0 && Math.abs(value) < 0.01;
	const write = (each: number) =>
		formatNumber(each, tiny ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 });
	// Amounts of money have cents or none, never one decimal.
	const money = (each: number) =>
		Number.isInteger(each) || tiny
			? write(each)
			: formatNumber(each, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	const [, sign, rest] = /^([$€£¥])(.*)$/.exec(unit) ?? [];
	if (sign !== undefined) return `${value < 0 ? "-" : ""}${sign}${money(Math.abs(value))}${rest}`;
	return unit === "" ? write(value) : unit === "%" ? `${write(value)}%` : `${write(value)} ${unit}`;
}

/** A value on an axis whose others are `step` away. */
const tick = (value: number, step: number) =>
	step >= 1000
		? formatNumber(value, { notation: "compact", maximumSignificantDigits: 4 })
		: formatNumber(value, { maximumFractionDigits: Math.max(0, 1 - Math.floor(Math.log10(step))) });

const number = (value: number, decimals: number) =>
	formatNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const percent = (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}%`;
const outOf = (value: number, of: number) => `${formatNumber(value)} / ${formatNumber(of)}`;
const time = (at: number) => formatTime(at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const messages = genuiPlugin.messages({
	en: {
		sum,
		tick,
		number,
		percent,
		outOf,
		preparing: (title: string) => `Preparing ${title}`,
		preparingPlain: "Preparing something to show",
		showed: (title: string) => `Showed ${title}`,
		showedPlain: "Showed something",
		showedCount: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Showed" : "showed"} ${count === 1 ? "something" : `${count} things`}`,
		kind: "Generative UI",
		kindNote: "Agents can answer with tables, forms, choices and charts, in the chat and in a panel beside it.",
		kindHidden: "Disabled here: agents here and below answer in text.",
		composeLabel: "Show parts you can use",
		panel: "Panel",
		openPanel: "Open panel",
		emptied: "Emptied the panel",
		noPanel: "Not available",
		panelEmpty: "Nothing here yet",
		panelEmptyHow: "Ask Pi to keep something here while it works, such as a dashboard or a checklist.",
		updated: (at: number) => `Updated ${time(at)}`,
		send: "Send",
		sent: "Sent",
		sentWords: (words: string) => `Sent: ${words}`,
		change: "Change",
		mayNot: "You can't write in this session.",
		recommended: "Recommended",
		pickOne: "Pick one first.",
		pickSome: "Pick at least one first.",
		tickSome: "Tick at least one row first.",
		withCount: (words: string, count: number) => `${words} (${count})`,
		ticked: "Ticked",
		fillIn: (count: number) => (count === 1 ? "One field needs a look." : `${count} fields need a look.`),
		required: "Needed",
		optional: "optional",
		notANumber: "Not a number",
		atLeast: (least: number) => `At least ${formatNumber(least)}`,
		atMost: (most: number) => `At most ${formatNumber(most)}`,
		choose: "Choose…",
		yes: "Yes",
		no: "No",
		secrets: (labels: string) => `Left out: ${labels}. A form here never asks for passwords, keys or codes.`,
		right: "Right",
		wrong: "Not quite",
		yourPick: "your pick",
		quiz: "Quiz",
		score: (right: number, of: number) => `${right} of ${of} right`,
		sendScore: "Send result",
		again: "Start over",
		filter: "Filter rows",
		table: "Table",
		found: (count: number) => (count === 1 ? "1 row found." : `${count} rows found.`),
		moreRows: (count: number) => (count === 1 ? "1 more row not shown." : `${count} more rows not shown.`),
		showAll: (count: number) => `Show all ${count} rows`,
		showFewer: "Show fewer",
		chartAsTable: "Shown as a table: these numbers make no clear chart.",
		missing: "no data",
		point: "Point on the line",
		startsAt: (value: number, unit: string) => `The axis starts at ${sum(value, unit)}, not at zero.`,
		diagram: "Diagram",
		notDrawn: "This part couldn't be drawn. What it says:",
		tooDeep: "Nested too deep to draw. What it says:",
		left: (count: number) => (count === 1 ? "1 more part not shown." : `${count} more parts not shown.`),
		done: "done",
		now: "in progress",
		next: "to do",
		failed: "failed",
		good: "Good",
		warn: "Warning",
		bad: "Problem",
		info: "Note",
	},
	es: {
		sum,
		tick,
		number,
		percent,
		outOf,
		preparing: (title: string) => `Preparando ${title}`,
		preparingPlain: "Preparando algo para mostrar",
		showed: (title: string) => `Mostró ${title}`,
		showedPlain: "Mostró algo",
		showedCount: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Mostró" : "mostró"} ${count === 1 ? "algo" : `${count} cosas`}`,
		kind: "Interfaz generativa",
		kindNote:
			"Los agentes pueden responder con tablas, formularios, opciones y gráficos, en el chat y en un panel al lado.",
		kindHidden: "Desactivado aquí: los agentes de aquí y de más abajo responden con texto.",
		composeLabel: "Mostrar partes que puedes usar",
		panel: "Panel",
		openPanel: "Abrir panel",
		emptied: "Vació el panel",
		noPanel: "No disponible",
		panelEmpty: "Aún no hay nada",
		panelEmptyHow: "Pídele a Pi que mantenga algo aquí mientras trabaja, como un tablero o una lista de tareas.",
		updated: (at: number) => `Actualizado a las ${time(at)}`,
		send: "Enviar",
		sent: "Enviado",
		sentWords: (words: string) => `Enviado: ${words}`,
		change: "Cambiar",
		mayNot: "No puedes escribir en esta sesión.",
		recommended: "Recomendado",
		pickOne: "Elige una primero.",
		pickSome: "Elige al menos una primero.",
		tickSome: "Marca al menos una fila primero.",
		withCount: (words: string, count: number) => `${words} (${count})`,
		ticked: "Marcada",
		fillIn: (count: number) => (count === 1 ? "Revisa un campo." : `Revisa ${count} campos.`),
		required: "Hace falta",
		optional: "opcional",
		notANumber: "No es un número",
		atLeast: (least: number) => `Al menos ${formatNumber(least)}`,
		atMost: (most: number) => `Como mucho ${formatNumber(most)}`,
		choose: "Elige…",
		yes: "Sí",
		no: "No",
		secrets: (labels: string) => `Omitido: ${labels}. Aquí un formulario nunca pide contraseñas, claves ni códigos.`,
		right: "Correcto",
		wrong: "No exactamente",
		yourPick: "tu respuesta",
		quiz: "Cuestionario",
		score: (right: number, of: number) => `${right} de ${of} correctas`,
		sendScore: "Enviar resultado",
		again: "Empezar de nuevo",
		filter: "Filtrar filas",
		table: "Tabla",
		found: (count: number) => (count === 1 ? "1 fila encontrada." : `${count} filas encontradas.`),
		moreRows: (count: number) => (count === 1 ? "1 fila más sin mostrar." : `${count} filas más sin mostrar.`),
		showAll: (count: number) => `Mostrar las ${count} filas`,
		showFewer: "Mostrar menos",
		chartAsTable: "Se muestra como tabla: estos números no dan un gráfico claro.",
		missing: "sin datos",
		point: "Punto de la línea",
		startsAt: (value: number, unit: string) => `El eje empieza en ${sum(value, unit)}, no en cero.`,
		diagram: "Diagrama",
		notDrawn: "Esta parte no se pudo dibujar. Lo que dice:",
		tooDeep: "Demasiado anidado para dibujarlo. Lo que dice:",
		left: (count: number) => (count === 1 ? "1 parte más sin mostrar." : `${count} partes más sin mostrar.`),
		done: "hecho",
		now: "en curso",
		next: "pendiente",
		failed: "falló",
		good: "Bien",
		warn: "Aviso",
		bad: "Problema",
		info: "Nota",
	},
});
