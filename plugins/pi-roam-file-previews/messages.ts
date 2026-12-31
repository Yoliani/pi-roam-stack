// The texts people read.

import { formatBytes } from "@earendil-works/pi-roam/v1";
import { previewsPlugin } from "./plugin.ts";

export const messages = previewsPlugin.messages({
	en: {
		group: "Files",
		shown: "Preview attached files",
		shownHint: "Pictures and the first lines of texts, in the chat and in the message box",
		attached: "Attached files",
		open: (name: string) => `Open ${name}`,
		remove: (name: string) => `Remove ${name}`,
		removed: (name: string) => `Removed ${name}`,
		size: (bytes: number) => formatBytes(bytes),
		pages: (count: number) => (count === 1 ? "1 page" : `${count} pages`),
		loading: "Loading…",
		uploading: (percent: number) => `Uploading, ${percent}%`,
		waits: "Uploads when you send",
		failed: (name: string) => `${name} didn't upload.`,
		tooLarge: "Too large to preview",
		noPicture: "No preview for this picture",
		noFile: "Not a file",
		noAccess: "You can't open this file here",
		notLoaded: "This file can't be loaded now",
		noAttach: "Files can't be attached here.",
	},
	es: {
		group: "Archivos",
		shown: "Vista previa de los archivos adjuntos",
		shownHint: "Las imágenes y las primeras líneas de los textos, en el chat y en el cuadro de mensaje",
		attached: "Archivos adjuntos",
		open: (name: string) => `Abrir ${name}`,
		remove: (name: string) => `Quitar ${name}`,
		removed: (name: string) => `Se quitó ${name}`,
		size: (bytes: number) => formatBytes(bytes),
		pages: (count: number) => (count === 1 ? "1 página" : `${count} páginas`),
		loading: "Cargando…",
		uploading: (percent: number) => `Subiendo, ${percent} %`,
		waits: "Se sube al enviar",
		failed: (name: string) => `${name} no se subió.`,
		tooLarge: "Demasiado grande para la vista previa",
		noPicture: "Esta imagen no tiene vista previa",
		noFile: "No es un archivo",
		noAccess: "No puedes abrir este archivo aquí",
		notLoaded: "Este archivo no se puede cargar ahora",
		noAttach: "Aquí no se pueden adjuntar archivos.",
	},
});
