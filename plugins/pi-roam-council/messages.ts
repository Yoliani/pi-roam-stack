// The texts people read, in English and Spanish.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import type { TurnState, Why } from "./contract.ts";
import { councilPlugin } from "./plugin.ts";

const dollars = (cost: number) =>
	formatNumber(cost, {
		style: "currency",
		currency: "USD",
		minimumFractionDigits: 2,
		maximumFractionDigits: cost > 0 && cost < 0.01 ? 4 : 2,
	});
const day = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

const STATE_EN: Record<TurnState, string> = {
	running: "Under way",
	done: "Done",
	stopped: "Stopped",
	failed: "Without an outcome",
	interrupted: "Interrupted",
};
const STATE_ES: Record<TurnState, string> = {
	running: "En curso",
	done: "Terminada",
	stopped: "Detenida",
	failed: "Sin resultado",
	interrupted: "Interrumpida",
};
const WHY_EN: Record<Why, string> = {
	"": "",
	slow: "It took longer than this council waits.",
	empty: "Its answer was empty.",
	error: "Its model failed.",
};
const WHY_ES: Record<Why, string> = {
	"": "",
	slow: "Tardó más de lo que espera este consejo.",
	empty: "Su respuesta llegó vacía.",
	error: "Su modelo falló.",
};

export const messages = councilPlugin.messages({
	en: {
		tickRead: "Read its discussions",
		tickAsk: "Ask it, and stop or retry",
		tickEdit: "Change who sits in it, remove discussions",

		kind: "Council",
		view: "Discussions",
		councils: "Councils",
		discussing: "Discussing",
		newAnswer: "A new answer",
		newCouncil: "New council",
		more: "Show more",

		members: "Members",
		membersHint: "Two to six. The same model may sit twice with different parts.",
		leftOut: (providers: string) =>
			`Not here: ${providers}. Its models keep tools of their own, and members get text only.`,
		member: (letter: string) => `Member ${letter}`,
		role: "Its part (optional)",
		roleSuch: (at: number) =>
			`Such as: ${
				[
					"look for what can go wrong",
					"argue for the simplest thing that works",
					"think of the people who have to live with it",
					"check the facts and the numbers",
					"defend the less obvious choice",
					"say what everybody forgets",
				][at] ?? ""
			}`,
		addMember: "Add a member",
		removeMember: (letter: string) => `Remove member ${letter}`,
		chair: "Who sums up",
		chairOther: "Another model",
		rounds: "Rounds",
		roundsHint: "In the first they answer alone. In each further one they read the others and may change their mind.",
		wait: "Longest wait for an answer",
		minutes: (count: number) => (count === 1 ? "1 minute" : `${formatNumber(count)} minutes`),
		noModels: "No model can be used here yet. Add a model provider first.",
		needModel: (letter: string) => `Choose a model for member ${letter}.`,
		needChair: "Choose the model that sums up.",
		save: "Save",
		saved: "Saved",

		question: "Question",
		ask: "What should they discuss?",
		followUp: "Ask a follow-up",
		material: "Text that goes with it",
		addMaterial: "Add text",
		start: "Start",
		estimate: (calls: number, cost: number, unpriced: number) =>
			[
				`${formatNumber(calls)} model calls`,
				...(unpriced < calls ? [`roughly ${dollars(cost)}, an estimate`] : []),
				...(unpriced === 0
					? []
					: [
							unpriced === calls
								? "on a plan or price unknown"
								: `${formatNumber(unpriced)} on a plan or price unknown`,
						]),
			].join(" · "),
		edit: "Change the council",
		gone: (name: string) => `${name} can't be used here any more. Change the council to go on.`,
		readOnly: "You can read this council's discussions, not ask it.",

		past: "Discussions",
		none: "Nothing asked yet.",
		state: (state: string) => STATE_EN[state as TurnState],
		rowLine: (at: number, turns: number) => (turns === 1 ? day(at) : `${day(at)} · ${formatNumber(turns)} questions`),
		remove: "Remove this discussion",
		removeAct: "Remove",
		removeText: "Its questions and answers are deleted. This can't be undone.",

		stop: "Stop",
		opening: "Getting the models ready…",
		inRound: (round: number, rounds: number, done: number, of: number) =>
			`Round ${round} of ${rounds} · ${done} of ${of} have answered`,
		summingUp: "Everyone has answered. Now it is summed up…",
		answering: "Answering…",
		roundAt: (round: number) => (round === 1 ? "Round 1: alone" : `Round ${round}`),
		round: "Round",

		outcome: "Outcome",
		by: (name: string) => `Summed up by ${name}`,
		agreed: "They agree",
		disputed: "Still disputed",
		settle: "What would settle it",
		noAgreed: "On nothing that all of them said.",
		noDisputed: "Nothing, by what they said last.",
		cut: "It was longer than what is kept.",
		changed: (how: string): string => (how === "yes" ? "Changed its mind" : "Changed its mind in part"),
		readThem: "Read their reasons",
		foldThem: "Fold their reasons",
		noAnswer: "No answer",
		notAsked: "Not asked in this round",
		missing: (why: string) => WHY_EN[why as Why],
		askAgain: "Ask it again",
		askAgainHint: (calls: number) =>
			`${formatNumber(calls)} model calls, the new summary among them. The others won't see its answer.`,
		stopped: "You stopped it. What was said until then is below.",
		interrupted: "Pi stopped in the middle. Nothing is called again by itself.",
		failed: (why: string): string =>
			why === "tooFew"
				? "Fewer than two answered, so there is nothing to discuss."
				: why === "chair"
					? "The answers are below, but they could not be summed up."
					: "The models could not be called.",
		goOn: (calls: number) => (calls === 1 ? "Go on (1 model call)" : `Go on (${formatNumber(calls)} model calls)`),
		spent: (cost: number, unpriced: number) =>
			unpriced === 0
				? `Cost ${dollars(cost)}`
				: cost === 0
					? "Cost not known, or on a plan"
					: `Cost ${dollars(cost)}, and calls whose price isn't known`,
		byAgent: "Asked by an agent",
		loading: "Loading…",

		tooMany: (max: number) =>
			`${formatNumber(max)} discussions are under way in this Pi. Wait until one ends, or stop one.`,
		noDiscussion: "This discussion isn't here any more.",
		underWay: "Its last question is still under way.",
		modelGone: (name: string) => `${name} can't be used here any more. Change the council first.`,
		noQuestion: "Write a question first.",
	},
	es: {
		tickRead: "Leer sus debates",
		tickAsk: "Preguntarle, y detener o reintentar",
		tickEdit: "Cambiar quién lo forma, quitar debates",

		kind: "Consejo",
		view: "Debates",
		councils: "Consejos",
		discussing: "Debatiendo",
		newAnswer: "Una respuesta nueva",
		newCouncil: "Nuevo consejo",
		more: "Mostrar más",

		members: "Miembros",
		membersHint: "De dos a seis. El mismo modelo puede estar dos veces con papeles distintos.",
		leftOut: (providers: string) =>
			`Aquí no: ${providers}. Sus modelos conservan herramientas propias, y los miembros solo reciben texto.`,
		member: (letter: string) => `Miembro ${letter}`,
		role: "Su papel (opcional)",
		roleSuch: (at: number) =>
			`Por ejemplo: ${
				[
					"busca qué puede salir mal",
					"defiende lo más simple que funcione",
					"piensa en quienes tendrán que vivir con ello",
					"comprueba los hechos y los números",
					"defiende la opción menos evidente",
					"di lo que todos olvidan",
				][at] ?? ""
			}`,
		addMember: "Añadir un miembro",
		removeMember: (letter: string) => `Quitar al miembro ${letter}`,
		chair: "Quién resume",
		chairOther: "Otro modelo",
		rounds: "Rondas",
		roundsHint:
			"En la primera responden a solas. En cada una de las siguientes leen a los demás y pueden cambiar de opinión.",
		wait: "Espera máxima por respuesta",
		minutes: (count: number) => (count === 1 ? "1 minuto" : `${formatNumber(count)} minutos`),
		noModels: "Aquí todavía no se puede usar ningún modelo. Añade antes un proveedor de modelos.",
		needModel: (letter: string) => `Elige un modelo para el miembro ${letter}.`,
		needChair: "Elige el modelo que resume.",
		save: "Guardar",
		saved: "Guardado",

		question: "Pregunta",
		ask: "¿Qué deben debatir?",
		followUp: "Seguir preguntando",
		material: "Texto que la acompaña",
		addMaterial: "Añadir texto",
		start: "Empezar",
		estimate: (calls: number, cost: number, unpriced: number) =>
			[
				`${formatNumber(calls)} llamadas a modelos`,
				...(unpriced < calls ? [`unos ${dollars(cost)}, una estimación`] : []),
				...(unpriced === 0
					? []
					: [
							unpriced === calls
								? "en un plan o de precio desconocido"
								: `${formatNumber(unpriced)} en un plan o de precio desconocido`,
						]),
			].join(" · "),
		edit: "Cambiar el consejo",
		gone: (name: string) => `${name} ya no se puede usar aquí. Cambia el consejo para seguir.`,
		readOnly: "Puedes leer los debates de este consejo, no preguntarle.",

		past: "Debates",
		none: "Todavía no se ha preguntado nada.",
		state: (state: string) => STATE_ES[state as TurnState],
		rowLine: (at: number, turns: number) => (turns === 1 ? day(at) : `${day(at)} · ${formatNumber(turns)} preguntas`),
		remove: "Quitar este debate",
		removeAct: "Quitar",
		removeText: "Se borran sus preguntas y respuestas. No se puede deshacer.",

		stop: "Detener",
		opening: "Preparando los modelos…",
		inRound: (round: number, rounds: number, done: number, of: number) =>
			`Ronda ${round} de ${rounds} · han respondido ${done} de ${of}`,
		summingUp: "Todos han respondido. Ahora se resume…",
		answering: "Respondiendo…",
		roundAt: (round: number) => (round === 1 ? "Ronda 1: a solas" : `Ronda ${round}`),
		round: "Ronda",

		outcome: "Resultado",
		by: (name: string) => `Resumen de ${name}`,
		agreed: "Están de acuerdo",
		disputed: "Sigue en disputa",
		settle: "Qué lo resolvería",
		noAgreed: "En nada que hayan dicho todos.",
		noDisputed: "Nada, según lo último que dijeron.",
		cut: "Era más largo de lo que se guarda.",
		changed: (how: string): string => (how === "yes" ? "Cambió de opinión" : "Cambió de opinión en parte"),
		readThem: "Leer sus razones",
		foldThem: "Plegar sus razones",
		noAnswer: "Sin respuesta",
		notAsked: "No se le preguntó en esta ronda",
		missing: (why: string) => WHY_ES[why as Why],
		askAgain: "Preguntarle otra vez",
		askAgainHint: (calls: number) =>
			`${formatNumber(calls)} llamadas a modelos, con el nuevo resumen. Los demás no verán su respuesta.`,
		stopped: "Lo detuviste. Lo dicho hasta entonces está abajo.",
		interrupted: "Pi se detuvo a mitad. Nada se vuelve a llamar por sí solo.",
		failed: (why: string): string =>
			why === "tooFew"
				? "Respondieron menos de dos, así que no hay nada que debatir."
				: why === "chair"
					? "Las respuestas están abajo, pero no se pudieron resumir."
					: "No se pudo llamar a los modelos.",
		goOn: (calls: number) =>
			calls === 1 ? "Seguir (1 llamada a un modelo)" : `Seguir (${formatNumber(calls)} llamadas a modelos)`,
		spent: (cost: number, unpriced: number) =>
			unpriced === 0
				? `Costó ${dollars(cost)}`
				: cost === 0
					? "Coste desconocido, o en un plan"
					: `Costó ${dollars(cost)}, más llamadas de precio desconocido`,
		byAgent: "Preguntado por un agente",
		loading: "Cargando…",

		tooMany: (max: number) =>
			`Hay ${formatNumber(max)} debates en curso en este Pi. Espera a que acabe uno, o detén alguno.`,
		noDiscussion: "Este debate ya no está aquí.",
		underWay: "Su última pregunta sigue en curso.",
		modelGone: (name: string) => `${name} ya no se puede usar aquí. Cambia antes el consejo.`,
		noQuestion: "Escribe antes una pregunta.",
	},
});
