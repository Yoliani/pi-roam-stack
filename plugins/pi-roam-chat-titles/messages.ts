// The texts people read, in English and Spanish.

import { titlesPlugin } from "./plugin.ts";

export const messages = titlesPlugin.messages({
	en: {
		title: "Chat titles",
		tickRead: "See the Chat titles settings",
		tickUse: "Give new chats a title",
		tickEdit: "Change the Chat titles settings",
		hiddenLine: "Disabled here: chats here and below keep their first message as their name.",
		on: "Write a title for new chats",
		sent: "The first message of a new chat is sent to the model that writes its title, and counts against that model's quota.",
		preferred: "Use the default model",
		preferredLine: (model: string, provider: string) =>
			`${model} at ${provider}, at low effort. Without it, the chat's own model.`,
		ownLine: "Each chat's own model. With OpenAI Codex connected, its small model instead.",
		makeLater: "Pick the model once it's made.",
		write: "Write a new title",
		writing: "Writing a title…",
		right: "You can't rename this chat.",
		off: "Chat titles are switched off here.",
		model: "No model here can write a title. Check Chat titles in Settings.",
		failed: "The model gave no title. Try again.",
		empty: "There is nothing to name this chat from yet.",
	},
	es: {
		title: "Títulos de chat",
		tickRead: "Ver los ajustes de Títulos de chat",
		tickUse: "Poner título a los chats nuevos",
		tickEdit: "Cambiar los ajustes de Títulos de chat",
		hiddenLine: "Desactivado aquí: los chats de aquí y de más abajo conservan su primer mensaje como nombre.",
		on: "Escribir un título en los chats nuevos",
		sent: "El primer mensaje de un chat nuevo se envía al modelo que escribe su título y consume la cuota de ese modelo.",
		preferred: "Usar el modelo predeterminado",
		preferredLine: (model: string, provider: string) =>
			`${model} de ${provider}, con esfuerzo bajo. Si no está, el modelo del chat.`,
		ownLine: "El modelo de cada chat. Con OpenAI Codex conectado, su modelo pequeño.",
		makeLater: "Elige el modelo cuando lo hayas creado.",
		write: "Escribir un título nuevo",
		writing: "Escribiendo un título…",
		right: "No puedes cambiar el nombre de este chat.",
		off: "Los títulos de chat están desactivados aquí.",
		model: "Ningún modelo de aquí puede escribir un título. Revisa Títulos de chat en Ajustes.",
		failed: "El modelo no dio un título. Inténtalo de nuevo.",
		empty: "Todavía no hay de qué sacar un título para este chat.",
	},
});
