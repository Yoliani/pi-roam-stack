// The texts people read, in English and Spanish.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { visionPlugin } from "./plugin.ts";

/** Dollars with two digits that say something: "$0.0082", "$0.12". */
const money = (dollars: number) =>
	dollars > 0 && dollars < 0.0001
		? `< ${formatNumber(0.0001, { style: "currency", currency: "USD", maximumFractionDigits: 4 })}`
		: formatNumber(dollars, {
				style: "currency",
				currency: "USD",
				...(dollars < 1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 }),
			});

type Place = "first" | "later";

export const messages = visionPlugin.messages({
	en: {
		title: "Vision",
		tickRead: "See the Vision settings",
		tickUse: "Ask about pictures",
		tickEdit: "Change the Vision settings",
		hiddenLine: "Disabled here: agents here and below can't ask about pictures.",
		note: "For agents whose model can't see pictures: they ask another model about a screenshot or an attached picture. Agents that can see don't get it.",
		on: "Ask about pictures",
		automatic: "Choose the model automatically",
		automaticLine: "The best one for about a cent a picture or less, going by price.",
		model: "Model",
		looking: "Looking for models that can see…",
		sentTo: (provider: string) => `The pictures and the agent's question are sent to ${provider}.`,
		costs: (dollars: number) => `About ${money(dollars)} a picture at list price.`,
		costUnknown: "The price isn't known here; a plan may cover it.",
		none: "None of your model providers has a model that can see pictures. Add one to use this.",
		gone: "The chosen model isn't offered here any more. Agents can't look at pictures until you pick another.",
		makeLater: "Pick the model once it's made.",
		cardLooking: (what: string) => `Looking at ${what}`,
		cardLooked: (what: string) => `Looked at ${what}`,
		cardLookingPlain: "Looking at a picture",
		cardLookedPlain: "Looked at a picture",
		cardLookingMany: (count: number) => `Looking at ${count} pictures`,
		cardLookedMany: (count: number) => `Looked at ${count} pictures`,
		cardCount: (count: number, place: Place) =>
			`${place === "first" ? "Looked" : "looked"} at pictures ${count === 1 ? "once" : `${count} times`}`,
		by: (model: string, provider: string, cost: number | null) =>
			`${model}, ${provider} · ${cost === null ? "price unknown" : money(cost)}`,
	},
	es: {
		title: "Visión",
		tickRead: "Ver los ajustes de Visión",
		tickUse: "Preguntar por imágenes",
		tickEdit: "Cambiar los ajustes de Visión",
		hiddenLine: "Desactivado aquí: los agentes de aquí y de más abajo no pueden preguntar por imágenes.",
		note: "Para los agentes cuyo modelo no ve imágenes: le preguntan a otro modelo por una captura o una imagen adjunta. Los que sí ven no lo reciben.",
		on: "Preguntar por imágenes",
		automatic: "Elegir el modelo automáticamente",
		automaticLine: "El mejor por alrededor de un centavo por imagen o menos, según su precio.",
		model: "Modelo",
		looking: "Buscando modelos que ven…",
		sentTo: (provider: string) => `Las imágenes y la pregunta del agente se envían a ${provider}.`,
		costs: (dollars: number) => `Unos ${money(dollars)} por imagen a precio de lista.`,
		costUnknown: "Aquí no se conoce el precio; puede que lo cubra un plan.",
		none: "Ninguno de tus proveedores tiene un modelo que vea imágenes. Agrega uno para usar esto.",
		gone: "El modelo elegido ya no se ofrece aquí. Los agentes no pueden mirar imágenes hasta que elijas otro.",
		makeLater: "Elige el modelo cuando lo hayas creado.",
		cardLooking: (what: string) => `Mirando ${what}`,
		cardLooked: (what: string) => `Miró ${what}`,
		cardLookingPlain: "Mirando una imagen",
		cardLookedPlain: "Miró una imagen",
		cardLookingMany: (count: number) => `Mirando ${count} imágenes`,
		cardLookedMany: (count: number) => `Miró ${count} imágenes`,
		cardCount: (count: number, place: Place) =>
			`${place === "first" ? "Miró" : "miró"} imágenes ${count === 1 ? "una vez" : `${count} veces`}`,
		by: (model: string, provider: string, cost: number | null) =>
			`${model}, ${provider} · ${cost === null ? "precio desconocido" : money(cost)}`,
	},
});
