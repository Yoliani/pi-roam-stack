// Invented data, a drawing of each kind and what is hard about it: for the tests and the pictures.

export const BARS = {
	kind: "bars",
	title: "Browser tests take two thirds of the build",
	unit: "s",
	labels: ["Install", "Lint", "Unit tests", "Browser tests", "Publish", "Cache"],
	series: [{ name: "Time", values: [48, 35, 110, 380, null, 0] }],
	note: "Median of 20 runs",
};

export const NEGATIVE = {
	kind: "bars",
	title: "Change in active users after the redesign, by the page where they arrived",
	unit: "%",
	labels: [
		"Pricing",
		"Documentation, getting started with a self-hosted server",
		"Blog",
		"Home",
		"Community showcase",
	],
	series: [{ name: "Change", values: [12.4, -8.25, -21, 0.4, 3] }],
};

export const GROUPS = {
	kind: "bars",
	title: "Response time by region",
	unit: "ms",
	labels: ["Frankfurt", "Virginia", "Singapore"],
	series: [
		{ name: "Today", values: [120, 180, 410] },
		{ name: "Cache", values: [45, 60, 95] },
		{ name: "Edge", values: [30, 38, 52] },
		{ name: "Edge and cache", values: [18, null, 24] },
	],
};

export const LINE = {
	kind: "line",
	title: "Errors fell on both apps after the fix of 4 December",
	unit: "errors a day",
	labels: ["1 Dec", "2 Dec", "3 Dec", "4 Dec", "5 Dec", "6 Dec", "7 Dec", "8 Dec"],
	series: [
		{ name: "Web", values: [1240, 1320, 1290, null, 610, 540, 520, 505] },
		{ name: "Mobile", values: [820, 805, 840, 830, 790, 640, 560, 530] },
	],
};

export const ONE_LINE = {
	kind: "line",
	title: "Memory climbs until each restart",
	unit: "MB",
	labels: Array.from(
		{ length: 96 },
		(_, at) => `${String(Math.floor(at / 4)).padStart(2, "0")}:${at % 4 === 0 ? "00" : (at % 4) * 15}`,
	),
	series: [
		{ name: "Memory", values: Array.from({ length: 96 }, (_, at) => 410 + (at % 32) * 19 + ((at * 7) % 5) * 6) },
	],
	note: "Every 15 minutes, one server",
};

export const FOUR_LINES = {
	kind: "line",
	title: "Balance by product, in a bad year",
	unit: "€",
	labels: ["January", "March", "May", "July", "September", "November"],
	series: [
		{ name: "Subscriptions for teams", values: [12000, 14500, 13800, 16100, 17000, 18200] },
		{ name: "Subscriptions for people", values: [8000, 7600, 9100, 9900, 12400, 17100] },
		{ name: "Hardware", values: [-3000, -6500, -9000, -4200, -1200, 900] },
		{ name: "Support", values: [2000, 2100, 1800, 2400, 2200, null] },
	],
};

/** Two forks, a skipped step and a way back over three. */
export const FLOW = {
	kind: "flow",
	title: "What happens to a webhook",
	steps: [
		{ text: "The webhook arrives" },
		{
			text: "Is its signature valid?",
			next: [
				{ to: 3, label: "no" },
				{ to: 4, label: "yes" },
			],
		},
		{ text: "Refused with 401", next: [] },
		{ text: "Waits in the queue" },
		{
			text: "A worker processes it",
			next: [
				{ to: 6, label: "works" },
				{ to: 7, label: "fails" },
			],
		},
		{ text: "Marked as done", next: [] },
		{
			text: "Has it failed five times?",
			next: [
				{ to: 4, label: "no, try again" },
				{ to: 8, label: "yes" },
			],
		},
		{ text: "Goes to the dead letters", note: "The team is told in the chat", next: [] },
	],
};

/** Every arrow at once: long texts, lanes that cross, two ways into a step and a step that repeats itself. */
export const TANGLE = {
	kind: "flow",
	title: "Releasing",
	steps: [
		{
			text: "Pick the changes that go out this week, with whoever wrote them and whoever has to support them afterwards",
			next: [{ to: 2 }, { to: 5, label: "only texts changed" }],
		},
		{ text: "Build", next: [{ to: 2, label: "flaky" }, { to: 3 }] },
		{
			text: "Test",
			next: [
				{ to: 4, label: "pass" },
				{ to: 2, label: "a build problem" },
				{ to: 1, label: "a wrong change" },
			],
		},
		{
			text: "Try it with ten people",
			next: [
				{ to: 6, label: "good" },
				{ to: 1, label: "bad" },
			],
		},
		{ text: "Read the texts once more", next: [{ to: 6 }] },
		{ text: "Release" },
	],
};

export const COMPARE = {
	kind: "compare",
	title: "Where to keep the sessions",
	options: ["Postgres", "Redis", "A file"],
	rows: [
		{ name: "Monthly cost", cells: ["$15", "$30", "$0"] },
		{ name: "Survives a restart", cells: ["Yes", "Only with persistence turned on", "Yes"] },
		{ name: "Several machines", cells: ["Yes", "Yes", null] },
	],
	pick: 1,
};

/** As many options as fit, with cells that need room. */
export const FOUR_OPTIONS = {
	kind: "compare",
	title: "How to send the reminders",
	options: ["A queue in the database", "A hosted queue", "A scheduler on each machine", "The mail provider's own"],
	rows: [
		{
			name: "What it takes",
			cells: [
				"One table and a worker",
				"An account and its secrets",
				"Nothing new to run",
				"Their templates and interface",
			],
		},
		{ name: "Survives a restart", cells: ["Yes", "Yes", "Only what was already sent", null] },
	],
	pick: 1,
};

export const UNUSABLE = {
	...BARS,
	title: "With a value that is no number",
	series: [{ name: "Time", values: [48, "35 to 40", 110, 380, null, 0] }],
};

/** A step that leads nowhere, so its steps show as a table. */
export const LOST_STEP = {
	kind: "flow",
	title: "A flow that leads nowhere",
	steps: [{ text: "Ask", note: "By mail", next: [{ to: 7, label: "yes" }] }, { text: "Wait" }],
};

export const HOSTILE = {
	kind: "compare",
	title: "<img src=x onerror=alert(1)>",
	options: ["[here](https://bad.example)", "<script>window.bad = 1</script>"],
	rows: [{ name: "https://bad.example/steal", cells: ["javascript:alert(1)", "<a href='https://bad.example'>x</a>"] }],
	note: "x".repeat(500),
};
