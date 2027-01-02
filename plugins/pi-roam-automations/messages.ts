// The texts people read, in English and Spanish.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import type { Left, Lost, RunState, RunWhy } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";

/** Weekday `day` (0: Monday) as the reader's language shortens it. */
const dayName = (day: number) => formatTime(Date.UTC(2024, 0, 1 + day), { weekday: "short", timeZone: "UTC" });
const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WORKDAYS = "mon,tue,wed,thu,fri";
/** A wall clock's day and time as the reader's language writes them, whatever its zone. */
const wallClock = (day: string, time: string) =>
	formatTime(Date.parse(`${day}T${time}:00Z`), { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const dayNames = (days: string) =>
	days
		.split(",")
		.map((day) => dayName(WEEK.indexOf(day)))
		.join(", ");
/** `zone` after a time, where it isn't the reader's own: "Europe/Madrid" as "Madrid". */
const inZone = (zone: string) => (zone === "" ? "" : ` (${zone.split("/").at(-1)!.replaceAll("_", " ")})`);

const unitEn = (count: number, one: string) => (count === 1 ? one : `${formatNumber(count)} ${one}s`);
const everyEn = (minutes: number) =>
	`Every ${minutes % 1440 === 0 ? unitEn(minutes / 1440, "day") : minutes % 60 === 0 ? unitEn(minutes / 60, "hour") : unitEn(minutes, "minute")}`;
const everyEs = (minutes: number) => {
	const [count, one, many] =
		minutes % 1440 === 0
			? [minutes / 1440, "día", "días"]
			: minutes % 60 === 0
				? [minutes / 60, "hora", "horas"]
				: [minutes, "minuto", "minutos"];
	return count === 1 ? `Cada ${one}` : `Cada ${formatNumber(Number(count))} ${many}`;
};

const LOST_EN: Record<Lost, string> = {
	sessionGone: "its session was deleted",
	sessionArchived: "its session is archived",
	sessionAccess: "you may no longer write to its session",
	placeGone: "the place for its sessions was deleted",
	placeArchived: "the place for its sessions is archived",
	placeAccess: "you may not start sessions in that place",
	machineAccess: "you may not use that machine there",
	modelGone: "its model isn't chosen or available any more",
	notOwner: "only this Pi's owner can have GitHub start it",
	commandAccess: "you may not run commands on its command's machine there, or that machine is gone",
};
const LOST_ES: Record<Lost, string> = {
	sessionGone: "se eliminó su sesión",
	sessionArchived: "su sesión está archivada",
	sessionAccess: "ya no puedes escribir en su sesión",
	placeGone: "se eliminó el lugar de sus sesiones",
	placeArchived: "el lugar de sus sesiones está archivado",
	placeAccess: "no puedes iniciar sesiones en ese lugar",
	machineAccess: "no puedes usar esa máquina allí",
	modelGone: "su modelo ya no está elegido o disponible",
	notOwner: "solo el propietario de este Pi puede hacer que GitHub la inicie",
	commandAccess: "no puedes ejecutar comandos en la máquina de su comando allí, o esa máquina ya no está",
};
const WHY_EN: Record<RunWhy, string> = {
	"": "",
	...LOST_EN,
	limit: "too many new sessions in 24 hours",
	interrupted: "Pi stopped while its session was being made, so it was not tried again",
	notMade: "its session could not be made",
	notReached: "its session could not be reached",
	noAnswer: "nothing came of it",
	model: "the model failed",
	noModel: "no model is chosen, or it isn't available",
	noKeeping:
		"its command could not be run: that machine can't keep one running, as Pi's helper is missing there or too old",
	away: "its command could not be run: the machine can't be reached",
	noFolder: "its command could not be run: the folder isn't there",
	notStarted: "its command could not be started",
	tooMuch: "its command was ended: it printed more than 2 MB",
	checkLost: "nobody knows how its command ended, so it was not run again",
};
const WHY_ES: Record<RunWhy, string> = {
	"": "",
	...LOST_ES,
	limit: "demasiadas sesiones nuevas en 24 horas",
	interrupted: "Pi se detuvo mientras creaba su sesión, así que no se volvió a intentar",
	notMade: "no se pudo crear su sesión",
	notReached: "no se pudo llegar a su sesión",
	noAnswer: "no salió nada de ella",
	model: "falló el modelo",
	noModel: "no hay ningún modelo elegido, o no está disponible",
	noKeeping:
		"no se pudo ejecutar su comando: esa máquina no puede mantener uno en marcha, porque falta el ayudante de Pi o es demasiado antiguo",
	away: "no se pudo ejecutar su comando: no se llega a la máquina",
	noFolder: "no se pudo ejecutar su comando: la carpeta no está",
	notStarted: "no se pudo iniciar su comando",
	tooMuch: "se detuvo su comando: escribió más de 2 MB",
	checkLost: "nadie sabe cómo terminó su comando, así que no se volvió a ejecutar",
};
const STATE_EN: Record<RunState, string> = {
	claimed: "Starting",
	checking: "Running its command",
	making: "Starting",
	sending: "Starting",
	working: "Working",
	waiting: "Waits for an answer",
	done: "Done",
	failed: "Failed",
	stopped: "Stopped",
	quiet: "Quiet",
};
const STATE_ES: Record<RunState, string> = {
	claimed: "Empezando",
	checking: "Ejecutando su comando",
	making: "Empezando",
	sending: "Empezando",
	working: "Trabajando",
	waiting: "Espera una respuesta",
	done: "Terminada",
	failed: "Falló",
	stopped: "Detenida",
	quiet: "Sin novedad",
};
const LEFT_EN: Record<Left, string> = {
	"": "",
	asks: "it asks something",
	written: "somebody wrote in it",
	busy: "something still ran in it",
	scheduled: "something is to wake it later",
	open: "somebody had it open",
	denied: "you may not archive it there",
	failed: "archiving it failed",
	interrupted: "Pi stopped before it was archived",
	terminal: "its agent used a terminal, where something may still run",
};
const LEFT_ES: Record<Left, string> = {
	"": "",
	asks: "pregunta algo",
	written: "alguien escribió en ella",
	busy: "aún había algo en marcha en ella",
	scheduled: "algo la despertará más tarde",
	open: "alguien la tenía abierta",
	denied: "no puedes archivarla ahí",
	failed: "no se pudo archivar",
	interrupted: "Pi se detuvo antes de archivarla",
	terminal: "su agente usó un terminal, donde quizá aún haya algo en marcha",
};
const TOOLS_EN: Record<string, string> = {
	schedule: "Have themselves woken in their session",
	propose: "Propose automations to people",
	list: "List their own",
	change: "Change their own",
	pause: "Pause their own",
	resume: "Resume their own",
	remove: "Remove their own",
	"remind-person": "Set reminders for the person who asks",
	"list-reminders": "List the reminders they set",
	"remove-reminder": "Remove the reminders they set",
};
const TOOLS_ES: Record<string, string> = {
	schedule: "Hacer que se les despierte en su sesión",
	propose: "Proponer automatizaciones a las personas",
	list: "Listar las suyas",
	change: "Cambiar las suyas",
	pause: "Pausar las suyas",
	resume: "Reanudar las suyas",
	remove: "Quitar las suyas",
	"remind-person": "Poner recordatorios a quien se lo pide",
	"list-reminders": "Listar los recordatorios que pusieron",
	"remove-reminder": "Quitar los recordatorios que pusieron",
};

const TROUBLE_EN: Record<string, string> = {
	noPlugin: "it needs the Pull requests plugin, 0.5.0 or newer, which isn't on this Pi",
	oldPlugin: "the Pull requests plugin on this Pi is too old: it needs 0.5.0 or newer",
	noGh: "GitHub's command line (gh) isn't installed on this Pi's machine",
	signedOut: "gh isn't signed in on this Pi's machine. Run gh auth login there",
	limited: "GitHub allows no more requests for now",
	gone: "the repository isn't there, or your GitHub account may not see it",
	noBranch: "the branch isn't there",
	failed: "GitHub didn't answer as it should",
};
const TROUBLE_ES: Record<string, string> = {
	noPlugin: "necesita el plugin Pull requests, 0.5.0 o posterior, que no está en este Pi",
	oldPlugin: "el plugin Pull requests de este Pi es demasiado antiguo: necesita 0.5.0 o posterior",
	noGh: "la línea de comandos de GitHub (gh) no está instalada en la máquina de este Pi",
	signedOut: "gh no tiene la sesión iniciada en la máquina de este Pi. Ejecuta allí gh auth login",
	limited: "GitHub no admite más peticiones por ahora",
	gone: "el repositorio no está, o tu cuenta de GitHub no puede verlo",
	noBranch: "la rama no está",
	failed: "GitHub no respondió como debía",
};
/** `detail`, GitHub's own words, after ours. */
const withDetail = (words: string, detail: string) => (detail === "" ? words : `${words} (${detail})`);

const secondsEn = (seconds: number) =>
	seconds === 0
		? "less than 1 second"
		: seconds === 1 || seconds === 60
			? `1 ${seconds === 1 ? "second" : "minute"}`
			: seconds >= 60 && seconds % 60 === 0
				? unitEn(seconds / 60, "minute")
				: unitEn(seconds, "second");
const secondsEs = (seconds: number) => {
	if (seconds === 0) return "menos de 1 segundo";
	const [count, one] = seconds >= 60 && seconds % 60 === 0 ? [seconds / 60, "minuto"] : [seconds, "segundo"];
	return `${formatNumber(count)} ${one}${count === 1 ? "" : "s"}`;
};
/** When a command starts the agent, after "when". */
const WAKES_EN: Record<string, string> = {
	fails: "it fails",
	succeeds: "it succeeds",
	differs: "its output differs from the last run's",
};
const WAKES_ES: Record<string, string> = {
	fails: "falla",
	succeeds: "tiene éxito",
	differs: "su salida es distinta de la última",
};
const CHOICES_EN: Record<string, string> = {
	fails: "It fails",
	succeeds: "It succeeds",
	differs: "Its output differs from the last run's",
	shows: "A text is in its output",
};
const CHOICES_ES: Record<string, string> = {
	fails: "Falla",
	succeeds: "Tiene éxito",
	differs: "Su salida es distinta de la última",
	shows: "Hay un texto en su salida",
};

export const messages = automationsPlugin.messages({
	en: {
		title: "My automations",
		pageKind: "Automations",
		tickOpen: "Open",
		intro: "Tasks that run by themselves, with your rights, also when you aren't here.",
		add: "New automation",
		none: "No automations yet",
		noneHint: "For example: every weekday at nine, look at the open pull requests and tell me what waits for me.",
		all: (count: number) => `All ${formatNumber(count)}`,
		railLooks: (count: number) =>
			`My automations, ${count === 1 ? "1 needs a look" : `${formatNumber(count)} need a look`}`,
		railFailed: (paused: boolean, deaf: boolean): string => (paused ? "stopped" : deaf ? "can't listen" : "failed"),
		railDue: (at: number, today: boolean) => `due ${formatTime(at, today ? HOUR : DAY)}`,
		back: "My automations",
		notThere: "This automation isn't there any more, or isn't yours.",

		// When it runs.
		once: (day: string, time: string, zone: string) => `Once, ${wallClock(day, time)}${inZone(zone)}`,
		every: everyEn,
		clock: (time: string, days: string, zone: string) =>
			`${days === WEEK.join() ? "Every day" : days === WORKDAYS ? "Weekdays" : dayNames(days)} at ${time}${inZone(zone)}`,
		github: (event: string, repository: string, branch: string) =>
			event === "review"
				? `When your review is asked for in ${repository}`
				: `When checks fail in ${repository}${branch === "" ? "" : `, branch ${branch}`}`,
		listens: "Waits for GitHub",
		hearsNothing: (kind: string, detail: string) => `Hears nothing: ${withDetail(TROUBLE_EN[kind] ?? kind, detail)}`,
		triesAgain: "It tries again by itself. What it missed in the last 3 days comes then, as one run.",
		next: (at: number) => `Next: ${formatTime(at, AT)}`,
		over: "It ran once and is over",
		inMinutes: (count: number) => `in ${formatNumber(count)} min`,
		inHours: (count: number) => `in ${formatNumber(count)} h`,
		inDays: (count: number) => `in ${formatNumber(count)} d`,
		now: "now",

		// How it stands.
		paused: "Paused",
		pausedByAgent: "Paused by its agent",
		pausedFailures: "Paused: its last 3 runs failed",
		pausedLimit: "Paused: your automations started 20 new sessions in 24 hours",
		pausedOften: "Paused: GitHub started it 10 times in 24 hours",
		pausedRepoGone: `Paused: ${TROUBLE_EN.gone}`,
		pausedChecks: "Paused: its command could not be run 3 times in a row",
		pausedLost: (why: string) => `Paused: ${LOST_EN[why as Lost]}`,
		lastFailed: (why: string) => `Last run failed: ${WHY_EN[why as RunWhy]}`,
		runs: (state: string) => STATE_EN[state as RunState],
		waitsForYou: "Its last run waits for an answer",

		// One automation.
		runNow: "Run now",
		pause: "Pause",
		resume: "Resume",
		edit: "Edit",
		remove: "Remove",
		removeTitle: (name: string) => `Remove “${name}”?`,
		removeText: "It runs no more, and its history goes. Its sessions stay.",
		stop: "Stop this run",
		task: "Task",
		when: "When",
		where: "Where",
		model: "Model",
		placeDefault: "The place's default, which may change",
		hides: (count: number) =>
			count === 1
				? "Holds 1 character you couldn't see: it is marked below."
				: `Holds ${formatNumber(count)} characters you couldn't see: they are marked below.`,
		wholeTask: (length: string) => `Show the whole task (${length} characters)`,
		lessTask: "Show less",
		worksIn: "Works in",
		inFolder: (folder: string, machine: string) => `${folder} on ${machine}`,
		inScratch: (machine: string) => `A new empty folder on ${machine}`,
		thisDevice: "this device",
		unknownMachine: "a machine you can't see",
		onModel: (model: string, provider: string, thinking: string) => `${model} · ${provider} · thinking: ${thinking}`,
		unknownProvider: "a provider you can't see",
		notOffered: "This model isn't available there: it can't run.",
		sessionModel: "The session's own",
		noModel: "None chosen: its runs would fail",
		newIn: (place: string) => `A new session in ${place}`,
		wakes: (session: string) => `Wakes ${session}`,
		unknownPlace: "a place you can't see",
		unknownSession: "a session you can't see",
		goneSession: "a session that was deleted",
		awaySession: "a session that is archived",
		byAgent: "Set by the agent of that session, for that session alone",
		history: "History",
		noRuns: "It hasn't run yet.",
		byHand: "by hand",
		byGitHub: "by GitHub",
		checksFailed: (names: string) => `Failed: ${names}`,
		reviewAsked: (by: string) => `${by} asked for your review`,
		late: "late: Pi was off or asleep",
		runWhy: (why: string) => WHY_EN[why as RunWhy],
		skipped: (count: number) =>
			count === 1 ? "1 later run left out meanwhile" : `${formatNumber(count)} later runs left out meanwhile`,
		openSession: "Open session",
		restore: "Restore and open",
		archived: "Its session is archived.",
		left: (why: string) => `Its session was not archived: ${LEFT_EN[why as Left]}.`,
		archive: "Archive finished sessions",
		archiveHint:
			"Only once a run is done and nothing in its session waits for you. The result stays here, and you can restore the session.",
		archives: "Archived once its run is done",
		keeps: "Kept when its run is done",
		answerIt: "Answer it",
		checkNow: "Check now",
		quietChecks: (count: number) => (count === 1 ? "1 quiet check" : `${formatNumber(count)} quiet checks`),
		quietFrom: (from: number, to: number) => `${formatTime(from, AT)} to ${formatTime(to, AT)}`,
		lastResult: (result: string) => `The last one: ${result}`,
		ranCommand: (result: string) => `Its command: ${result}`,
		result: (exit: number, timedOut: boolean, seconds: number) =>
			timedOut
				? `stopped at its limit, after ${secondsEn(seconds)}`
				: `exit code ${exit}, after ${secondsEn(seconds)}`,
		commandFirst: "Runs a command first",
		command: "Command",
		startsWhen: (wakes: string, text: string) =>
			`Starts the agent when ${wakes === "shows" ? `its output has “${text}”` : WAKES_EN[wakes]}`,
		kept: "The last 100 runs are kept.",
		ranAt: (at: number) => formatTime(at, AT),

		// The form.
		newTitle: "New automation",
		editTitle: "Edit automation",
		name: "Name",
		nameHint: "Also the name of each new session.",
		taskHint: "Say all it needs: a new session knows nothing else, and nobody may be there to ask.",
		whenOnce: "Once",
		whenEvery: "Every so often",
		whenClock: "On a clock",
		whenGitHub: "On GitHub",
		repository: "Repository",
		repositoryHint: "As owner/name, or its address.",
		happens: "What happens",
		checksFail: "Checks fail",
		reviewWanted: "My review is asked for",
		branch: "Only this branch",
		branchHint: "Empty: the default branch and the open pull requests of those who may write in the repository.",
		githubHint:
			"Only what happens from now on counts, seen within about 5 minutes. Runs are at least 15 minutes apart, what comes meanwhile goes together, and after 10 in a day it pauses. What you do on GitHub yourself starts none, but a check that fails on your own push does.",
		cantOffer: (kind: string) => `This can't be set now: ${TROUBLE_EN[kind] ?? kind}.`,
		day: "Day",
		time: "Time",
		days: "Days",
		weekday: (day: number) => dayName(day),
		zone: "Time zone",
		count: "Every",
		unit: "Unit",
		minutes: "minutes",
		hours: "hours",
		daysUnit: "days",
		everyHint: "At least 15 minutes. The first run comes that long after you save.",
		preview: (times: string) =>
			`Next: ${times
				.split(",")
				.map((at) => formatTime(Number(at), AT))
				.join(" · ")}`,
		whereNew: "A new session",
		newHint: "Each run starts a new session there, which you find among your others while it isn't archived.",
		whereSession: "A session I have",
		place: "Project",
		pickPlace: "Choose where",
		session: "Session",
		pickSession: "Choose a session",
		sessionHint: "Each run waits until the session's agent is free, and uses the session's own model and folder.",
		moreSessions: "Show more sessions",
		starts: "Start the agent",
		startsAlways: "Every time",
		startsByCommand: "Only when a command says so",
		commandHint:
			"Runs each time in place of the agent, with nobody watching. While it gives no reason, no model is used.",
		startsIf: "Start it when",
		wakesIf: (wakes: string) => CHOICES_EN[wakes] ?? wakes,
		textIn: "Text to look for",
		textHint: "Exactly as it stands in the output, capitals too.",
		differsHint:
			"The first run only learns the output. An output with a time or a counter in it differs every time, so it starts the agent every time. To compare, a fingerprint of the output is kept, not its text.",
		holdsHint: "For as long as that is so, every run starts the agent, which costs a turn each time.",
		runsIn: "Runs in",
		pickFolder: "Choose a folder",
		limit: "Stopped after",
		seconds: secondsEn,
		commandRights:
			"It runs with your rights, as a terminal you open there does. They are checked at each run: once you may not run commands there, the automation pauses.",
		commandSecrets:
			"What it prints may hold secrets. When the agent starts, the last lines go to its model and stay in its session, for all who may read that. Otherwise none of it is kept.",
		tryIt: "Try the command",
		tryHint: "Runs it once, now. No agent starts, and nothing is kept.",
		tryNeeds: "Fill in the command and where it runs to try it.",
		trying: "Your last try is still running.",
		tried: (result: string) => `It ran: ${result}.`,
		notTried: (why: string) => `${WHY_EN[why as RunWhy]}.`,
		wouldStart: (starts: boolean): string => (starts ? "This would start the agent." : "This would start no agent."),
		learned: "Try it again to see whether its output stays the same.",
		sameAgain: "The same output as in your last try: this would start no agent.",
		otherAgain: "Another output than in your last try: this would start the agent.",
		printed: "Its output",
		printedEnd: "The last lines of its output",
		printedNothing: "It printed nothing.",
		rights:
			"Each run costs what its model costs. A run is left out while the last one goes on, and after 3 failures in a row it pauses.",
		save: "Save",
		create: "Create",
		cancel: "Cancel",
		missing: (what: string) =>
			({
				name: "Give it a name.",
				task: "Say what to do.",
				day: "Choose a day.",
				time: "Choose a time.",
				days: "Choose at least one day.",
				count: "Give a whole number: at least 15 minutes, at most 90 days.",
				repository: "Give the repository as owner/name.",
				branch: "That can't be a branch's name.",
				github: "GitHub can't be used here now.",
				place: "Choose where its sessions go.",
				session: "Choose the session to wake.",
				command: "Write the command.",
				commandText: "Write the text to look for in its output.",
				commandFolder: "Choose the folder the command runs in.",
				text: "Say what to remind you of.",
			})[what] ?? what,

		// An agent's proposal.
		proposalTitle: "Approve an automation",
		proposalNote:
			"Approved, it is yours: it runs with your rights, and you change or remove it under My automations.",
		approve: "Approve",
		decline: "Decline",
		approved: "Open it",
		cantApprove: "Someone else decides about this.",
		approvedByOther: "Somebody else already approved this.",

		// Reminders.
		reminders: "Reminders",
		addReminder: "New reminder",
		editReminder: "Edit reminder",
		dueReminders: "Reminders due",
		dueCount: (count: number, first: string) =>
			count === 1 ? `Reminder due: ${first}` : `${formatNumber(count)} reminders due, first: ${first}`,
		wasDue: (at: number) => `Due ${formatTime(at, AT)}`,
		putOff: (at: number, dueAt: number) => `${formatTime(at, AT)}, put off from ${formatTime(dueAt, AT)}`,
		comesAt: (at: number) => formatTime(at, AT),
		reminderDone: "Done",
		inAnHour: "In 1 hour",
		tomorrow: "Tomorrow",
		remindOf: "Remind me to",
		remindHint: "Shows in the sidebar and here until you deal with it. No agent runs for it.",
		readyTimes: "Ready times",
		thisEvening: "This evening",
		tomorrowAt: (at: number) => `Tomorrow, ${formatTime(at, HOUR)}`,
		mondayAt: (at: number) => `Next Monday, ${formatTime(at, HOUR)}`,
		repeats: "Repeating",
		setReminder: "Set reminder",
		removeReminderText: "It won't come again.",
		reminderFrom: (state: string) =>
			({
				here: "Set by an agent in a session of yours",
				archived: "The session it was set in is archived",
				gone: "The session it was set in was deleted",
				hidden: "Set in a session you can't see",
			})[state] ?? state,
		reminderProposalTitle: "Set a reminder",
		reminderProposalNote: "Only you see it. No agent runs for it.",
		reminderSet: "Open your reminders",

		// Refusals.
		noReminder: "This reminder isn't there any more, or isn't yours.",
		tooManyReminders: (max: number) =>
			`You have ${formatNumber(max)} reminders, the most there may be. Remove one first.`,
		noAutomation: "This automation isn't there any more, or isn't yours.",
		underWay: "Its last run is still going on.",
		queued: "This run waits behind other work in its session. It can't be taken back.",
		tooMany: (max: number) =>
			`You have ${formatNumber(max)} automations, those your sessions' agents set counted: the most there may be. Remove one first.`,
		noZone: (zone: string) => `“${zone}” is no time zone. Write one like Europe/Madrid.`,
		noDay: "That day isn't in the calendar.",
		timePassed: "That time has passed. Choose a later one.",
		tooFarAhead: "Choose a time within the next year.",
		ownSessionOnly: "An automation its agent set only wakes that session.",
		lost: (why: string) => `It can't run there: ${LOST_EN[why as Lost]}.`,
		cantRead: (kind: string, detail: string) => `Not set: ${withDetail(TROUBLE_EN[kind] ?? kind, detail)}.`,
		ownerOnly: "Only this Pi's owner can have GitHub start automations.",
		ownOnly: "Only an automation you made yourself can wait for GitHub.",
		ownCommand: "Only an automation you made yourself can run a command.",
		commandWhen: "Only an automation on a clock or every so often can run a command first.",

		// The agents' tools.
		toolsTitle: "Automations",
		toolsNote:
			"Agents can have themselves woken in their own session. Anything more, such as new sessions, they propose, and a person approves it. A reminder for the person who wrote last they set at once.",
		toolsHidden: "Disabled here: agents here and below set and propose no automations.",
		tool: (name: string) => TOOLS_EN[name] ?? name,
	},
	es: {
		title: "Mis automatizaciones",
		pageKind: "Automatizaciones",
		tickOpen: "Abrir",
		intro: "Tareas que se ejecutan solas, con tus permisos, también cuando no estás.",
		add: "Nueva automatización",
		none: "Aún no hay automatizaciones",
		noneHint:
			"Por ejemplo: cada día laborable a las nueve, mira los pull requests abiertos y dime qué espera por mí.",
		all: (count: number) => `Las ${formatNumber(count)}`,
		railLooks: (count: number) =>
			`Mis automatizaciones, ${count === 1 ? "1 necesita atención" : `${formatNumber(count)} necesitan atención`}`,
		railFailed: (paused: boolean, deaf: boolean): string => (paused ? "detenida" : deaf ? "no oye" : "falló"),
		railDue: (at: number, today: boolean) => `vence ${formatTime(at, today ? HOUR : DAY)}`,
		back: "Mis automatizaciones",
		notThere: "Esta automatización ya no está, o no es tuya.",

		once: (day: string, time: string, zone: string) => `Una vez, ${wallClock(day, time)}${inZone(zone)}`,
		every: everyEs,
		clock: (time: string, days: string, zone: string) =>
			`${days === WEEK.join() ? "Todos los días" : days === WORKDAYS ? "De lunes a viernes" : dayNames(days)} a las ${time}${inZone(zone)}`,
		github: (event: string, repository: string, branch: string) =>
			event === "review"
				? `Cuando te pidan una revisión en ${repository}`
				: `Cuando fallen comprobaciones en ${repository}${branch === "" ? "" : `, rama ${branch}`}`,
		listens: "Espera a GitHub",
		hearsNothing: (kind: string, detail: string) =>
			`No se entera de nada: ${withDetail(TROUBLE_ES[kind] ?? kind, detail)}`,
		triesAgain:
			"Lo intenta de nuevo sola. Lo que se perdió en los últimos 3 días llega entonces, en una sola ejecución.",
		next: (at: number) => `Próxima: ${formatTime(at, AT)}`,
		over: "Se ejecutó una vez y terminó",
		inMinutes: (count: number) => `en ${formatNumber(count)} min`,
		inHours: (count: number) => `en ${formatNumber(count)} h`,
		inDays: (count: number) => `en ${formatNumber(count)} d`,
		now: "ahora",

		paused: "En pausa",
		pausedByAgent: "En pausa por su agente",
		pausedFailures: "En pausa: fallaron sus 3 últimas ejecuciones",
		pausedLimit: "En pausa: tus automatizaciones iniciaron 20 sesiones en 24 horas",
		pausedOften: "En pausa: GitHub la inició 10 veces en 24 horas",
		pausedRepoGone: `En pausa: ${TROUBLE_ES.gone}`,
		pausedChecks: "En pausa: su comando no se pudo ejecutar 3 veces seguidas",
		pausedLost: (why: string) => `En pausa: ${LOST_ES[why as Lost]}`,
		lastFailed: (why: string) => `Falló la última vez: ${WHY_ES[why as RunWhy]}`,
		runs: (state: string) => STATE_ES[state as RunState],
		waitsForYou: "Su última ejecución espera una respuesta",

		runNow: "Ejecutar ahora",
		pause: "Pausar",
		resume: "Reanudar",
		edit: "Editar",
		remove: "Quitar",
		removeTitle: (name: string) => `¿Quitar «${name}»?`,
		removeText: "No se ejecuta más y su historial desaparece. Sus sesiones se quedan.",
		stop: "Detener esta ejecución",
		task: "Tarea",
		when: "Cuándo",
		where: "Dónde",
		model: "Modelo",
		placeDefault: "Lo que diga el lugar, que puede cambiar",
		hides: (count: number) =>
			count === 1
				? "Contiene 1 carácter que no verías: está marcado abajo."
				: `Contiene ${formatNumber(count)} caracteres que no verías: están marcados abajo.`,
		wholeTask: (length: string) => `Mostrar toda la tarea (${length} caracteres)`,
		lessTask: "Mostrar menos",
		worksIn: "Trabaja en",
		inFolder: (folder: string, machine: string) => `${folder} en ${machine}`,
		inScratch: (machine: string) => `Una carpeta nueva y vacía en ${machine}`,
		thisDevice: "este dispositivo",
		unknownMachine: "una máquina que no puedes ver",
		onModel: (model: string, provider: string, thinking: string) =>
			`${model} · ${provider} · razonamiento: ${thinking}`,
		unknownProvider: "un proveedor que no puedes ver",
		notOffered: "Este modelo no está disponible allí: no puede ejecutarse.",
		sessionModel: "El de la sesión",
		noModel: "Ninguno elegido: sus ejecuciones fallarían",
		newIn: (place: string) => `Una sesión nueva en ${place}`,
		wakes: (session: string) => `Despierta ${session}`,
		unknownPlace: "un lugar que no puedes ver",
		unknownSession: "una sesión que no puedes ver",
		goneSession: "una sesión eliminada",
		awaySession: "una sesión archivada",
		byAgent: "La puso el agente de esa sesión, solo para esa sesión",
		history: "Historial",
		noRuns: "Aún no se ha ejecutado.",
		byHand: "a mano",
		byGitHub: "por GitHub",
		checksFailed: (names: string) => `Fallaron: ${names}`,
		reviewAsked: (by: string) => `${by} pidió tu revisión`,
		late: "tarde: Pi estaba apagado o en reposo",
		runWhy: (why: string) => WHY_ES[why as RunWhy],
		skipped: (count: number) =>
			count === 1
				? "1 ejecución posterior omitida mientras tanto"
				: `${formatNumber(count)} ejecuciones posteriores omitidas mientras tanto`,
		openSession: "Abrir sesión",
		restore: "Restaurar y abrir",
		archived: "Su sesión está archivada.",
		left: (why: string) => `No se archivó su sesión: ${LEFT_ES[why as Left]}.`,
		archive: "Archivar las sesiones terminadas",
		archiveHint:
			"Solo cuando la ejecución terminó y nada en su sesión espera por ti. El resultado se queda aquí, y puedes restaurar la sesión.",
		archives: "Se archiva cuando termina su ejecución",
		keeps: "Se queda cuando termina su ejecución",
		answerIt: "Responder",
		checkNow: "Comprobar ahora",
		quietChecks: (count: number) =>
			count === 1 ? "1 comprobación sin novedad" : `${formatNumber(count)} comprobaciones sin novedad`,
		quietFrom: (from: number, to: number) => `de ${formatTime(from, AT)} a ${formatTime(to, AT)}`,
		lastResult: (result: string) => `La última: ${result}`,
		ranCommand: (result: string) => `Su comando: ${result}`,
		result: (exit: number, timedOut: boolean, seconds: number) =>
			timedOut
				? `detenido en su límite, tras ${secondsEs(seconds)}`
				: `código de salida ${exit}, tras ${secondsEs(seconds)}`,
		commandFirst: "Primero ejecuta un comando",
		command: "Comando",
		startsWhen: (wakes: string, text: string) =>
			`Inicia el agente cuando ${wakes === "shows" ? `su salida contiene «${text}»` : WAKES_ES[wakes]}`,
		kept: "Se guardan las últimas 100 ejecuciones.",
		ranAt: (at: number) => formatTime(at, AT),

		newTitle: "Nueva automatización",
		editTitle: "Editar automatización",
		name: "Nombre",
		nameHint: "También es el nombre de cada sesión nueva.",
		taskHint:
			"Di todo lo que necesita: una sesión nueva no sabe nada más, y puede que no haya nadie a quien preguntar.",
		whenOnce: "Una vez",
		whenEvery: "Cada cierto tiempo",
		whenClock: "A una hora",
		whenGitHub: "En GitHub",
		repository: "Repositorio",
		repositoryHint: "Como propietario/nombre, o su dirección.",
		happens: "Qué ocurre",
		checksFail: "Fallan comprobaciones",
		reviewWanted: "Me piden una revisión",
		branch: "Solo esta rama",
		branchHint: "Vacío: la rama principal y los pull requests abiertos de quienes pueden escribir en el repositorio.",
		githubHint:
			"Solo cuenta lo que ocurra desde ahora, y se ve en unos 5 minutos. Entre ejecuciones pasan al menos 15 minutos, lo que llega mientras tanto va junto, y tras 10 en un día se pausa. Lo que haces tú en GitHub no inicia ninguna, pero una comprobación que falla en tu propio push sí.",
		cantOffer: (kind: string) => `Ahora no se puede poner: ${TROUBLE_ES[kind] ?? kind}.`,
		day: "Día",
		time: "Hora",
		days: "Días",
		weekday: (day: number) => dayName(day),
		zone: "Zona horaria",
		count: "Cada",
		unit: "Unidad",
		minutes: "minutos",
		hours: "horas",
		daysUnit: "días",
		everyHint: "Al menos 15 minutos. La primera ejecución llega ese tiempo después de guardar.",
		preview: (times: string) =>
			`Próximas: ${times
				.split(",")
				.map((at) => formatTime(Number(at), AT))
				.join(" · ")}`,
		whereNew: "Una sesión nueva",
		newHint:
			"Cada ejecución inicia allí una sesión nueva, que encuentras entre las demás mientras no esté archivada.",
		whereSession: "Una que ya tengo",
		place: "Proyecto",
		pickPlace: "Elige dónde",
		session: "Sesión",
		pickSession: "Elige una sesión",
		sessionHint:
			"Cada ejecución espera a que el agente de la sesión esté libre, y usa el modelo y la carpeta de la sesión.",
		moreSessions: "Mostrar más sesiones",
		starts: "Iniciar el agente",
		startsAlways: "Siempre",
		startsByCommand: "Solo si un comando da motivo",
		commandHint:
			"Se ejecuta cada vez en lugar del agente, sin que nadie mire. Mientras no da motivo, no se usa ningún modelo.",
		startsIf: "Iniciarlo cuando",
		wakesIf: (wakes: string) => CHOICES_ES[wakes] ?? wakes,
		textIn: "Texto que se busca",
		textHint: "Tal como aparece en la salida, también las mayúsculas.",
		differsHint:
			"La primera vez solo aprende la salida. Una salida con una hora o un contador cambia siempre, así que inicia el agente siempre. Para comparar se guarda una huella de la salida, no su texto.",
		holdsHint: "Mientras siga así, cada ejecución inicia el agente, y cada vez cuesta un turno.",
		runsIn: "Se ejecuta en",
		pickFolder: "Elige una carpeta",
		limit: "Se detiene tras",
		seconds: secondsEs,
		commandRights:
			"Se ejecuta con tus permisos, como un terminal que abras allí, y se comprueban cada vez: cuando ya no puedas ejecutar comandos allí, la automatización se pausa.",
		commandSecrets:
			"Lo que escribe puede contener secretos. Cuando se inicia el agente, las últimas líneas van a su modelo y se quedan en su sesión, para quien pueda leerla. Si no, no se guarda nada de ello.",
		tryIt: "Probar el comando",
		tryHint: "Lo ejecuta una vez, ahora. No se inicia ningún agente y no se guarda nada.",
		tryNeeds: "Escribe el comando y dónde se ejecuta para probarlo.",
		trying: "Tu última prueba sigue en marcha.",
		tried: (result: string) => `Se ejecutó: ${result}.`,
		notTried: (why: string) => `${WHY_ES[why as RunWhy]}.`,
		wouldStart: (starts: boolean): string => (starts ? "Esto iniciaría el agente." : "Esto no iniciaría el agente."),
		learned: "Pruébalo otra vez para ver si su salida sigue igual.",
		sameAgain: "La misma salida que en tu última prueba: esto no iniciaría el agente.",
		otherAgain: "Otra salida que en tu última prueba: esto iniciaría el agente.",
		printed: "Su salida",
		printedEnd: "Las últimas líneas de su salida",
		printedNothing: "No escribió nada.",
		rights:
			"Cada ejecución cuesta lo que cueste su modelo. Se omite mientras la anterior sigue en marcha, y tras 3 fallos seguidos se pausa.",
		save: "Guardar",
		create: "Crear",
		cancel: "Cancelar",
		missing: (what: string) =>
			({
				name: "Ponle un nombre.",
				task: "Di qué hay que hacer.",
				day: "Elige un día.",
				time: "Elige una hora.",
				days: "Elige al menos un día.",
				count: "Escribe un número entero: al menos 15 minutos, como máximo 90 días.",
				repository: "Escribe el repositorio como propietario/nombre.",
				branch: "Eso no puede ser el nombre de una rama.",
				github: "GitHub no se puede usar aquí ahora.",
				place: "Elige dónde van sus sesiones.",
				session: "Elige la sesión que despierta.",
				command: "Escribe el comando.",
				commandText: "Escribe el texto que se busca en su salida.",
				commandFolder: "Elige la carpeta en la que se ejecuta el comando.",
				text: "Di qué hay que recordarte.",
			})[what] ?? what,

		proposalTitle: "Aprobar una automatización",
		proposalNote:
			"Si la apruebas, es tuya: se ejecuta con tus permisos, y la cambias o la quitas en Mis automatizaciones.",
		approve: "Aprobar",
		decline: "Rechazar",
		approved: "Abrirla",
		cantApprove: "Esto lo decide otra persona.",
		approvedByOther: "Otra persona ya lo aprobó.",

		reminders: "Recordatorios",
		addReminder: "Nuevo recordatorio",
		editReminder: "Editar recordatorio",
		dueReminders: "Recordatorios pendientes",
		dueCount: (count: number, first: string) =>
			count === 1
				? `Recordatorio pendiente: ${first}`
				: `${formatNumber(count)} recordatorios pendientes, el primero: ${first}`,
		wasDue: (at: number) => `Desde ${formatTime(at, AT)}`,
		putOff: (at: number, dueAt: number) => `${formatTime(at, AT)}, aplazado desde ${formatTime(dueAt, AT)}`,
		comesAt: (at: number) => formatTime(at, AT),
		reminderDone: "Hecho",
		inAnHour: "En 1 hora",
		tomorrow: "Mañana",
		remindOf: "Recuérdame",
		remindHint: "Aparece en la barra lateral y aquí hasta que lo atiendas. Ningún agente trabaja por él.",
		readyTimes: "Horas preparadas",
		thisEvening: "Esta tarde",
		tomorrowAt: (at: number) => `Mañana, ${formatTime(at, HOUR)}`,
		mondayAt: (at: number) => `El próximo lunes, ${formatTime(at, HOUR)}`,
		repeats: "Se repite",
		setReminder: "Poner recordatorio",
		removeReminderText: "No volverá a aparecer.",
		reminderFrom: (state: string) =>
			({
				here: "Lo puso un agente en una sesión tuya",
				archived: "La sesión en la que se puso está archivada",
				gone: "La sesión en la que se puso se eliminó",
				hidden: "Se puso en una sesión que no puedes ver",
			})[state] ?? state,
		reminderProposalTitle: "Poner un recordatorio",
		reminderProposalNote: "Solo lo ves tú. Ningún agente trabaja por él.",
		reminderSet: "Abrir tus recordatorios",

		noReminder: "Este recordatorio ya no está, o no es tuyo.",
		tooManyReminders: (max: number) => `Tienes ${formatNumber(max)} recordatorios, el máximo. Quita uno primero.`,
		noAutomation: "Esta automatización ya no está, o no es tuya.",
		underWay: "Su última ejecución sigue en marcha.",
		queued: "Esta ejecución espera detrás de otro trabajo en su sesión. No se puede retirar.",
		tooMany: (max: number) =>
			`Tienes ${formatNumber(max)} automatizaciones, contando las que pusieron los agentes de tus sesiones: el máximo. Quita una primero.`,
		noZone: (zone: string) => `«${zone}» no es una zona horaria. Escribe una como Europe/Madrid.`,
		noDay: "Ese día no está en el calendario.",
		timePassed: "Esa hora ya pasó. Elige una posterior.",
		tooFarAhead: "Elige una hora dentro del próximo año.",
		ownSessionOnly: "Una automatización que puso su agente solo despierta esa sesión.",
		lost: (why: string) => `No puede ejecutarse ahí: ${LOST_ES[why as Lost]}.`,
		cantRead: (kind: string, detail: string) => `No se guardó: ${withDetail(TROUBLE_ES[kind] ?? kind, detail)}.`,
		ownerOnly: "Solo el propietario de este Pi puede hacer que GitHub inicie automatizaciones.",
		ownOnly: "Solo una automatización que hiciste tú puede esperar a GitHub.",
		ownCommand: "Solo una automatización que hiciste tú puede ejecutar un comando.",
		commandWhen: "Solo una automatización a una hora o cada cierto tiempo puede ejecutar antes un comando.",

		toolsTitle: "Automatizaciones",
		toolsNote:
			"Los agentes pueden hacer que se les despierte en su propia sesión. Lo que vaya más allá, como sesiones nuevas, lo proponen y una persona lo aprueba. Un recordatorio para quien escribió el último lo ponen al momento.",
		toolsHidden: "Desactivado aquí: los agentes de aquí hacia abajo no ponen ni proponen automatizaciones.",
		tool: (name: string) => TOOLS_ES[name] ?? name,
	},
});

/** A time of day, in the reader's own zone. */
const HOUR: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

/** A moment, in the reader's own zone. */
const AT: Intl.DateTimeFormatOptions = {
	weekday: "short",
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
};
