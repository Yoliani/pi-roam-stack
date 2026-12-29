// The plugin's texts people read.

import { formatTime } from "@earendil-works/pi-roam/v1";
import type { HarnessId } from "./harnesses.ts";
import type { Level } from "./levels.ts";
import { harnessesPlugin } from "./plugin.ts";

const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", hour: "numeric", minute: "2-digit" };

export const messages = harnessesPlugin.messages({
	en: {
		kindTitle: "Harness conversation",
		view: "Conversation",
		tickRead: "Read",
		tickWrite: "Send",
		tickApprove: "Approve and configure",
		harness: "Harness",
		folder: "Folder on this device (a full path or ~/…)",
		folderMissing: "Name the folder the agent works in.",
		folderNotFull: "The folder must be a full path, such as /Users/you/project or ~/project.",
		notAFolder: "That folder isn't there on this device.",
		prompt: (harness: string) => `Message ${harness}`,
		send: "Send",
		stop: "Stop",
		empty: (harness: string, billing: string) =>
			`${harness} works in this folder with its own tools, its own settings and ${billing}.`,
		thought: "Thinking",
		you: "You",
		message: "Message",
		showMore: "Show more",
		showLess: "Show less",
		copyAnswer: "Copy answer",
		copied: "Copied",
		toolFailed: "Failed",
		toolStopped: "Stopped",
		starting: (harness: string) => `Starting ${harness}…`,
		working: "Working…",
		waiting: "Waiting for your answer",
		noDevice: "The harness runs on a machine you may not use here.",
		busy: "The agent is still working on the last message.",
		noQuestion: "That question was already answered.",
		noSetting: "The harness doesn't offer that setting now.",
		search: "Search",
		noneFound: "Nothing matches.",
		chooseHarness: (name: string) => `${name} works here. Go on with another`,
		goOnWith: "Go on with",
		switchLater: "Wait until it has finished, or stop it first",
		worksHere: "works here",
		goOnTitle: (name: string) => `Go on with ${name}?`,
		goOn: (name: string) => `Go on with ${name}`,
		toHarnessTold: (harness: string, billing: string) =>
			`${harness} takes over with your next message. It is told the messages and answers of this chat, not what tools gave. That text goes to its company and counts against ${billing}.`,
		toHarnessTools: (harness: string) =>
			`${harness} has its own tools, rules and memory. Pi's skills, subagents, checklist and other plugins aren't there.`,
		toHarnessMay: "It may work without asking: the button beside its model says what it may do here, and changes it.",
		toHarnessBack: "Nothing here is lost, and you can go back at any time.",
		toPiReads: (model: string, harness: string) =>
			`Pi takes over with your next message, with ${model}. It reads this whole chat, also what ${harness} said and did.`,
		toPiKeeps: (harness: string) =>
			`If you come back to ${harness}, it still knows its part and is told what was said meanwhile.`,
		plan: (harness: HarnessId): string =>
			({
				"claude-code": "your Claude plan",
				codex: "your ChatGPT plan or OpenAI key",
				opencode: "the providers you signed in to in OpenCode",
				antigravity: "your Google plan",
				devin: "your Devin plan",
			})[harness],
		install: (harness: HarnessId): string =>
			({
				"claude-code": "Claude Code (claude.com/claude-code) and Node.js",
				codex: "the Codex CLI (developers.openai.com/codex/cli) and Node.js",
				opencode: "OpenCode (opencode.ai)",
				antigravity: "the Antigravity CLI (antigravity.google)",
				devin: "the Devin CLI (brew install --cask devin-cli, or docs.devin.ai/cli; the desktop app alone isn't enough)",
			})[harness],
		whoWorks: "Who works on it",
		notInstalled: (harness: string, machine: string, install: string) =>
			`${harness} isn't installed on ${machine}. Install ${install} there, then look again.`,
		notSignedIn: (harness: string, machine: string, login: string) =>
			`${harness} isn't signed in on ${machine}. Run ${login} in a terminal there, then look again.`,
		notReadyOn: (harness: string, machines: string) => `${harness} isn't ready on: ${machines}.`,
		remoteControl:
			"Where your Claude Code turns on Remote Control at startup, it does so here too, and the chat may show in your Claude account.",
		itsDefault: "Its default model",
		speed: "Speed",
		speedIs: (id: string, name: string): string => (id === "" ? "normal" : name.toLowerCase()),
		speedTimes: (times: number) => `${times}x the price of its normal speed`,
		speedClaude: "Needs extra usage turned on in your Claude account.",
		modelsAsked: "Reading its models…",
		modelsAt: (at: number) => `Its models, as of ${formatTime(at, WHEN)}`,
		modelsTold: "Its models, as it told them at work",
		modelsKept: (harness: string, at: number) =>
			at === 0
				? `${harness} didn't list its models just now. These are from before.`
				: `${harness} didn't list its models just now. These are from ${formatTime(at, WHEN)}.`,
		modelsFailed: (harness: string, _at: number) =>
			`${harness} didn't list its models. It can still start on its default.`,
		runsWith: (what: string) => `Works with ${what}`,
		runsAtSpeed: (runs: string, asked: string, why: string) =>
			`Works at ${runs} speed, not ${asked} as chosen${why === "" ? "" : `: ${why}`}`,
		runsElse: (runs: string, asked: string, why: string) =>
			`Works with ${runs}, not ${asked} as chosen${why === "" ? "" : `: ${why}`}`,
		itsCommands: "The harness's commands",
		modeIs: (mode: string) => `Mode: ${mode}`,
		limitUsed: (name: string, used: number) => `${name}: ${used}% used`,
		limitResets: (at: number) => `resets ${formatTime(at, WHEN)}`,
		planOf: (done: number, all: number) => `Plan: ${done} of ${all} done`,
		takesNoMessage: (harness: string) =>
			`${harness} takes no message while it works. One you send now ends its turn after this step, and it goes on with your message.`,
		lookAgain: "Look again",
		agentAsksNothing: (harness: string) =>
			`An agent can't start a conversation with ${harness}: it wouldn't ask before it acts.`,
		fieldsTitle: "Answer a harness's questions",
		fieldsNote: "What you write goes to the harness and its company. Never enter a password or key.",
		fieldsSend: "Send answers",
		fieldsSkip: "Don't answer",
		fieldYes: "Yes",
		fieldNone: "No answer",
		fieldNeeded: (field: string) => `${field} (needed)`,
		// How much a harness may do without asking
		permission: (level: string) => `Permission: ${level}. What it may do without asking`,
		levelName: (level: Level | "", isPartial: boolean): string =>
			({
				"": "Its own mode",
				plan: "Plan only",
				ask: isPartial ? "Ask before commands" : "Ask first",
				edits: "Accept edits",
				auto: "Auto",
				bypass: "Bypass",
				own: "Its own settings",
			})[level],
		levelAbout: (level: Level, harness: HarnessId): string => {
			const isPartial = harness === "antigravity" || harness === "devin";
			if (level === "plan") return "Reads and plans, and changes nothing.";
			if (level === "ask")
				return isPartial
					? "Asks before it runs commands. Files in its folder it changes at once."
					: "Asks before it changes files or runs commands. One that only looks may run at once.";
			if (level === "edits")
				return harness === "codex"
					? "Works in its folder without asking. Asks before it goes outside or uses the internet."
					: "Changes files in its folder at once. Asks before it runs commands.";
			if (level === "auto") return "Does what it judges safe without asking, and asks about the rest.";
			if (level === "own") return "Does what its own settings allow, as in a terminal.";
			return "Never asks. It changes files and runs any command, also outside its folder.";
		},
		bypassRisk: "A web page or an issue it reads can lead it to do so.",
		levelsNote: (harness: string) =>
			`This is what ${harness} itself may do. A Pi agent it starts works with Pi's tools and doesn't ask first.`,
		levelNext: "A change counts from your next message.",
		moreThanParent: "A subagent can't do more than the chat it was started from.",
		levelRefused: (harness: string, asked: string, is: string, why: string) =>
			`${harness} didn't take ${asked}: ${why}. It works with ${is}.`,
		levelElse: (is: string, asked: string) => `Works with ${is}, not ${asked}`,
		waitForYou: (count: number) => (count === 1 ? "1 waits for you" : `${count} wait for you`),
		childrenAtWork: (count: number) => (count === 1 ? "1 harness at work" : `${count} harnesses at work`),
		childrenPermission: "What the harnesses this chat starts may do",
		listMayHoldMore:
			"This list may hold models your plan lacks. After its first answer here only those it offers are listed.",
		noLimit: "No limit",
		// The harnesses as models
		providerTitle: "Agent harnesses",
		tickLook: "See its settings",
		tickRules: "Change how harnesses start",
		tickLevels: "Change what new chats with harnesses may do",
		tickLeading: "Change whether harnesses start others",
		questionTitle: "Answer a harness",
		questionTooLong: "It can only be refused.",
		settingsNote:
			"These agents work with their own tools, rules and sign-in, on the machine a session works on. Choose one as a session's model, or let Pi's agent start several as subagents. The rules of their own settings, such as commands you always allowed there, still count.",
		howStarts: "What new chats and subagents may do without asking",
		startsHow: (harness: string) => `${harness} works with its own tools and rules.`,
		atOnce: "At work at once",
		atOnceNote: "In one session. With a number, the others wait for a place. It counts from each one's next turn.",
		leads: "Harnesses may start other agents",
		leadsNote:
			"A harness that a chat works on can start other harnesses and Pi's agents beside it. Harnesses may do no more than that chat. Pi's agents work with Pi's tools and don't ask first. All use your plans.",
		stepRan: (command: string) => `Ran ${command}`,
		stepRunning: (command: string) => `Running ${command}`,
		stepDone: (what: string) => what,
		stepUnnamed: "Worked",
		stepsTaken: (place: "first" | "later"): string => (place === "first" ? "Worked" : "worked"),
		// A harness's own subagents
		ownTitle: (harness: string) => `${harness}'s own subagents`,
		ownRunning: (count: number) => `${count} running`,
		ownFailed: (count: number) => `${count} failed`,
		ownLabel: (harness: string, count: string, failed: number) =>
			`${harness}'s own subagents: ${count}${failed === 0 ? "" : `, ${failed} failed`}`,
		ownGroupFailed: "Failed",
		ownGroupRunning: "Running",
		ownGroupDone: "Done",
		ownFilter: "Find a subagent",
		ownUnnamed: "Subagent",
		ownUnder: (name: string) => `under ${name}`,
		ownFailedOther: "It failed.",
		ownWaits: "Waits for your answer in the chat",
		ownStarted: "Started",
		messageCame: "Took a message",
		ownOpen: (name: string) => `Open ${name}`,
		ownEarlier: "What it did before isn't kept here.",
		ownNothing: (harness: string) => `${harness} told nothing of what it does yet.`,
		ownState: (state: "running" | "waits" | "done" | "failed" | "stopped" | "unknown") =>
			({
				running: "Works.",
				waits: "Waits for your answer in the chat.",
				done: "Done.",
				failed: "Failed.",
				stopped: "Stopped.",
				unknown: "Whether it still works isn't known.",
			})[state],
		ownLed: (harness: string) => `${harness} leads it: write to ${harness} in the chat.`,
	},
	es: {
		kindTitle: "Conversación con un agente externo",
		view: "Conversación",
		tickRead: "Leer",
		tickWrite: "Enviar",
		tickApprove: "Aprobar y configurar",
		harness: "Agente",
		folder: "Carpeta en este dispositivo (una ruta completa o ~/…)",
		folderMissing: "Indica la carpeta en la que trabaja el agente.",
		folderNotFull: "La carpeta debe ser una ruta completa, como /Users/you/project o ~/project.",
		notAFolder: "Esa carpeta no está en este dispositivo.",
		prompt: (harness: string) => `Mensaje para ${harness}`,
		send: "Enviar",
		stop: "Detener",
		empty: (harness: string, billing: string) =>
			`${harness} trabaja en esta carpeta con sus propias herramientas, su propia configuración y ${billing}.`,
		thought: "Pensando",
		you: "Tú",
		message: "Mensaje",
		showMore: "Mostrar más",
		showLess: "Mostrar menos",
		copyAnswer: "Copiar respuesta",
		copied: "Copiado",
		toolFailed: "Falló",
		toolStopped: "Detenido",
		starting: (harness: string) => `Iniciando ${harness}…`,
		working: "Trabajando…",
		waiting: "Espera tu respuesta",
		noDevice: "El agente trabaja en una máquina que no puedes usar aquí.",
		busy: "El agente todavía trabaja en el último mensaje.",
		noQuestion: "Esa pregunta ya tiene respuesta.",
		noSetting: "El agente no ofrece ese ajuste ahora.",
		search: "Buscar",
		noneFound: "No hay coincidencias.",
		chooseHarness: (name: string) => `${name} trabaja aquí. Seguir con otro`,
		goOnWith: "Seguir con",
		switchLater: "Espera a que termine, o detenlo primero",
		worksHere: "trabaja aquí",
		goOnTitle: (name: string) => `¿Seguir con ${name}?`,
		goOn: (name: string) => `Seguir con ${name}`,
		toHarnessTold: (harness: string, billing: string) =>
			`${harness} sigue con tu próximo mensaje. Recibe los mensajes y respuestas de este chat, no lo que dieron las herramientas. Ese texto va a su empresa y cuenta para ${billing}.`,
		toHarnessTools: (harness: string) =>
			`${harness} tiene sus propias herramientas, reglas y memoria. Las habilidades, los subagentes, la lista de tareas y otros complementos de Pi no están ahí.`,
		toHarnessMay:
			"Puede trabajar sin preguntar: el botón junto a su modelo dice lo que puede hacer aquí, y lo cambia.",
		toHarnessBack: "Aquí no se pierde nada, y puedes volver cuando quieras.",
		toPiReads: (model: string, harness: string) =>
			`Pi sigue con tu próximo mensaje, con ${model}. Lee todo este chat, también lo que dijo e hizo ${harness}.`,
		toPiKeeps: (harness: string) =>
			`Si vuelves a ${harness}, todavía conoce su parte y se le cuenta lo que se dijo mientras tanto.`,
		plan: (harness: HarnessId): string =>
			({
				"claude-code": "tu plan de Claude",
				codex: "tu plan de ChatGPT o tu clave de OpenAI",
				opencode: "los proveedores con los que iniciaste sesión en OpenCode",
				antigravity: "tu plan de Google",
				devin: "tu plan de Devin",
			})[harness],
		install: (harness: HarnessId): string =>
			({
				"claude-code": "Claude Code (claude.com/claude-code) y Node.js",
				codex: "la CLI de Codex (developers.openai.com/codex/cli) y Node.js",
				opencode: "OpenCode (opencode.ai)",
				antigravity: "la CLI de Antigravity (antigravity.google)",
				devin: "la CLI de Devin (brew install --cask devin-cli, o docs.devin.ai/cli; la app de escritorio sola no basta)",
			})[harness],
		whoWorks: "Quién trabaja en esto",
		notInstalled: (harness: string, machine: string, install: string) =>
			`${harness} no está instalado en ${machine}. Instala allí: ${install}. Luego vuelve a comprobar.`,
		notSignedIn: (harness: string, machine: string, login: string) =>
			`${harness} no tiene la sesión iniciada en ${machine}. Ejecuta ${login} en una terminal de esa máquina y vuelve a comprobar.`,
		notReadyOn: (harness: string, machines: string) => `${harness} no está listo en: ${machines}.`,
		remoteControl:
			"Si tu Claude Code activa Remote Control al iniciar, aquí también lo hace, y el chat puede aparecer en tu cuenta de Claude.",
		itsDefault: "Su modelo predeterminado",
		speed: "Velocidad",
		speedIs: (id: string, name: string): string =>
			({ "": "normal", fast: "rápido", ultrafast: "ultrarrápido", priority: "prioritario" })[id] ??
			name.toLowerCase(),
		speedTimes: (times: number) => `${times} veces el precio de su velocidad normal`,
		speedClaude: "Necesita el uso adicional activado en tu cuenta de Claude.",
		modelsAsked: "Leyendo sus modelos…",
		modelsAt: (at: number) => `Sus modelos, leídos: ${formatTime(at, WHEN)}`,
		modelsTold: "Sus modelos, como los dijo al trabajar",
		modelsKept: (harness: string, at: number) =>
			at === 0
				? `${harness} no dio su lista de modelos ahora. Estos son de antes.`
				: `${harness} no dio su lista de modelos ahora. Estos son de antes: ${formatTime(at, WHEN)}.`,
		modelsFailed: (harness: string, _at: number) =>
			`${harness} no dio su lista de modelos. Aun así puede empezar con el predeterminado.`,
		runsWith: (what: string) => `Trabaja con ${what}`,
		// "Velocidad" is feminine: rápida.
		runsAtSpeed: (runs: string, asked: string, why: string) =>
			`Trabaja a velocidad ${runs.replace(/o$/, "a")}, no ${asked.replace(/o$/, "a")} como se eligió${why === "" ? "" : `: ${why}`}`,
		runsElse: (runs: string, asked: string, why: string) =>
			`Trabaja con ${runs}, no con ${asked} como se eligió${why === "" ? "" : `: ${why}`}`,
		itsCommands: "Comandos del agente",
		modeIs: (mode: string) => `Modo: ${mode}`,
		limitUsed: (name: string, used: number) => `${name}: ${used} % usado`,
		limitResets: (at: number) => `se renueva ${formatTime(at, WHEN)}`,
		planOf: (done: number, all: number) => `Plan: ${done} de ${all} hechos`,
		takesNoMessage: (harness: string) =>
			`${harness} no acepta mensajes mientras trabaja. Si envías uno ahora, su turno termina tras este paso y sigue con tu mensaje.`,
		lookAgain: "Volver a comprobar",
		agentAsksNothing: (harness: string) =>
			`Un agente no puede iniciar una conversación con ${harness}: no preguntaría antes de actuar.`,
		fieldsTitle: "Responder a las preguntas de un agente",
		fieldsNote: "Lo que escribes va al agente y a su empresa. Nunca pongas una contraseña ni una clave.",
		fieldsSend: "Enviar respuestas",
		fieldsSkip: "No responder",
		fieldYes: "Sí",
		fieldNone: "Sin respuesta",
		fieldNeeded: (field: string) => `${field} (necesario)`,
		permission: (level: string) => `Permiso: ${level}. Lo que puede hacer sin preguntar`,
		levelName: (level: Level | "", isPartial: boolean): string =>
			({
				"": "Su propio modo",
				plan: "Solo planear",
				ask: isPartial ? "Preguntar antes de comandos" : "Preguntar antes",
				edits: "Aceptar cambios",
				auto: "Auto",
				bypass: "Sin preguntar",
				own: "Su configuración",
			})[level],
		levelAbout: (level: Level, harness: HarnessId): string => {
			const isPartial = harness === "antigravity" || harness === "devin";
			if (level === "plan") return "Lee y planea, y no cambia nada.";
			if (level === "ask")
				return isPartial
					? "Pregunta antes de ejecutar comandos. Los archivos de su carpeta los cambia de inmediato."
					: "Pregunta antes de cambiar archivos o ejecutar comandos. Uno que solo mira puede ejecutarse de inmediato.";
			if (level === "edits")
				return harness === "codex"
					? "Trabaja en su carpeta sin preguntar. Pregunta antes de salir de ella o usar internet."
					: "Cambia archivos de su carpeta de inmediato. Pregunta antes de ejecutar comandos.";
			if (level === "auto") return "Hace sin preguntar lo que considera seguro, y pregunta por lo demás.";
			if (level === "own") return "Hace lo que permite su propia configuración, como en una terminal.";
			return "Nunca pregunta (bypass). Cambia archivos y ejecuta cualquier comando, también fuera de su carpeta.";
		},
		bypassRisk: "Una página web o un issue que lee puede llevarlo a hacerlo.",
		levelsNote: (harness: string) =>
			`Esto es lo que puede hacer ${harness}. Un agente de Pi que inicie trabaja con las herramientas de Pi y no pregunta antes.`,
		levelNext: "Un cambio vale desde tu próximo mensaje.",
		moreThanParent: "Un subagente no puede hacer más que el chat que lo inició.",
		levelRefused: (harness: string, asked: string, is: string, why: string) =>
			`${harness} no aceptó «${asked}»: ${why}. Trabaja con «${is}».`,
		levelElse: (is: string, asked: string) => `Trabaja con «${is}», no con «${asked}»`,
		waitForYou: (count: number) => (count === 1 ? "1 espera tu respuesta" : `${count} esperan tu respuesta`),
		childrenAtWork: (count: number) =>
			count === 1 ? "1 agente externo trabaja" : `${count} agentes externos trabajan`,
		childrenPermission: "Lo que pueden hacer los agentes externos que inicia este chat",
		listMayHoldMore:
			"Esta lista puede tener modelos que tu plan no incluye. Tras su primera respuesta aquí solo se muestran los que ofrece.",
		noLimit: "Sin límite",
		providerTitle: "Agentes externos",
		tickLook: "Ver sus ajustes",
		tickRules: "Cambiar cómo se inician",
		tickLevels: "Cambiar lo que pueden hacer los chats nuevos",
		tickLeading: "Cambiar si los agentes externos inician otros",
		questionTitle: "Responder a un agente externo",
		questionTooLong: "Solo se puede rechazar.",
		settingsNote:
			"Estos agentes trabajan con sus propias herramientas, reglas e inicio de sesión, en la máquina de cada sesión. Elige uno como modelo de una sesión, o deja que el agente de Pi inicie varios como subagentes. Las reglas de su propia configuración, como los comandos que siempre permitiste allí, siguen valiendo.",
		howStarts: "Lo que los chats y subagentes nuevos pueden hacer sin preguntar",
		startsHow: (harness: string) => `${harness} trabaja con sus propias herramientas y reglas.`,
		atOnce: "A la vez",
		atOnceNote: "En una sesión. Con un número, los demás esperan un lugar. Vale desde el próximo turno de cada uno.",
		leads: "Los agentes externos pueden iniciar otros agentes",
		leadsNote:
			"El agente externo con el que trabaja un chat puede iniciar otros agentes externos y agentes de Pi a su lado. Los externos no pueden hacer más que ese chat. Los de Pi trabajan con las herramientas de Pi y no preguntan antes. Todos usan tus planes.",
		stepRan: (command: string) => `Ejecutó ${command}`,
		stepRunning: (command: string) => `Ejecutando ${command}`,
		stepDone: (what: string) => what,
		stepUnnamed: "Trabajó",
		stepsTaken: (place: "first" | "later"): string => (place === "first" ? "Trabajó" : "trabajó"),
		ownTitle: (harness: string) => `Subagentes propios de ${harness}`,
		ownRunning: (count: number) => `${count} en curso`,
		ownFailed: (count: number) => (count === 1 ? "1 falló" : `${count} fallaron`),
		ownLabel: (harness: string, count: string, failed: number) =>
			`Subagentes propios de ${harness}: ${count}${failed === 0 ? "" : `, ${failed} con error`}`,
		ownGroupFailed: "Con error",
		ownGroupRunning: "En curso",
		ownGroupDone: "Terminados",
		ownFilter: "Buscar un subagente",
		ownUnnamed: "Subagente",
		ownUnder: (name: string) => `bajo ${name}`,
		ownFailedOther: "Falló.",
		ownWaits: "Espera tu respuesta en el chat",
		ownStarted: "Iniciado",
		messageCame: "Recibió un mensaje",
		ownOpen: (name: string) => `Abrir ${name}`,
		ownEarlier: "Lo que hizo antes no se guarda aquí.",
		ownNothing: (harness: string) => `${harness} aún no dijo nada de lo que hace.`,
		ownState: (state: "running" | "waits" | "done" | "failed" | "stopped" | "unknown") =>
			({
				running: "Trabaja.",
				waits: "Espera tu respuesta en el chat.",
				done: "Terminado.",
				failed: "Falló.",
				stopped: "Detenido.",
				unknown: "No se sabe si sigue trabajando.",
			})[state],
		ownLed: (harness: string) => `Lo dirige ${harness}: escríbele a ${harness} en el chat.`,
	},
});
