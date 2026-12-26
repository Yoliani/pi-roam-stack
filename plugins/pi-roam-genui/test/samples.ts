// What an agent might compose, for the tests and the pictures. All of it is made up.

const days = (count: number) => Array.from({ length: count }, (_, at) => `${at + 1} Dec`);

export const SHIPPING = {
	title: "Ways to ship the beans",
	items: [
		{
			type: "table",
			columns: ["Way", "Per box (€)", "Arrives", "Status", "Fit"],
			bars: ["Fit"],
			rows: [
				["Postal parcel", 4.9, "1–2 days", { text: "Ready", tone: "good" }, 88],
				["Bike courier", 7.5, "Same day", { text: "City only", tone: "warn" }, 61],
				["Pick up at the shop", 0, "Next morning", { text: "Ready", tone: "good" }, 47],
			],
		},
		{
			type: "choices",
			question: "Which one should the shop offer first?",
			options: [
				{ name: "Postal parcel", note: "Reaches every customer, €4.90 a box", pick: true },
				{ name: "Bike courier", note: "Same day, only inside the city" },
				{ name: "Pick up at the shop", note: "Free, for people nearby" },
			],
			send: "Plan it",
		},
	],
};

export const BOOKING = {
	title: "Tasting evening",
	items: [
		{
			type: "form",
			fields: [
				{ id: "name", label: "Name of the group", kind: "text", required: true },
				{ id: "date", label: "Date", kind: "date", value: "2026-02-12", required: true },
				{ id: "people", label: "People", kind: "number", min: 2, max: 24, value: 8, required: true },
				{ id: "budget", label: "Budget each", kind: "number", unit: "€" },
				{ id: "room", label: "Room", kind: "one", options: ["Bar", "Back room", "Terrace"], value: "Bar" },
				{ id: "roasts", label: "Roasts to try", kind: "many", options: ["Light", "Medium", "Dark", "Decaf"] },
				{ id: "snacks", label: "Snacks", kind: "yes", value: true },
				{ id: "notes", label: "Anything else", kind: "long", hint: "Allergies, music, a speech" },
			],
			send: "Book it",
		},
	],
};

export const WHAT_IF = {
	title: "What a new roaster costs",
	items: [
		{
			type: "form",
			fields: [
				{ id: "price", label: "Price", kind: "slider", min: 4000, max: 20000, step: 500, value: 9500, unit: "€" },
				{ id: "years", label: "Years in use", kind: "slider", min: 1, max: 10, value: 5 },
				{
					id: "kilos",
					label: "Kilos a month",
					kind: "slider",
					min: 20,
					max: 400,
					step: 10,
					value: 120,
					unit: "kg",
				},
			],
			results: [
				{ label: "A month", formula: "price / (years * 12)", unit: "€" },
				{ label: "A kilo", formula: "price / (years * 12 * kilos)", unit: "€" },
			],
		},
	],
};

export const DASHBOARD = {
	title: "Release 2.4",
	panel: true,
	items: [
		{
			type: "stats",
			stats: [
				{ label: "Tests", value: "412", note: "3 failing", tone: "bad" },
				{ label: "Coverage", value: "87.2%", note: "+0.4 since 2.3", tone: "good" },
				{ label: "Open issues", value: "6" },
			],
		},
		{
			type: "progress",
			bars: [
				{ label: "Unit tests", value: 409, of: 412 },
				{ label: "Browser tests", value: 64 },
			],
		},
		{
			type: "tabs",
			tabs: [
				{
					name: "Steps",
					items: [
						{
							type: "steps",
							steps: [
								{ text: "Freeze the branch", state: "done" },
								{ text: "Migrate the test database", note: "Took 4 minutes", state: "done" },
								{ text: "Fix the export", note: "Dates lose their time zone", state: "failed" },
								{ text: "Run the browser tests", state: "now" },
								{ text: "Write the changelog", state: "next" },
							],
						},
					],
				},
				{
					name: "Failures",
					items: [
						{
							type: "table",
							columns: ["Test", "Since"],
							rows: [
								["export keeps the time zone", "2 days"],
								["export of an empty list", "2 days"],
								["login on a slow network", "today"],
							],
						},
					],
				},
				{
					name: "Speed",
					items: [
						{
							type: "chart",
							kind: "line",
							labels: days(12),
							unit: "s",
							series: [
								{ name: "Whole run", values: [310, 322, 318, 335, 341, 338, 352, 349, 300, 296, 291, 288] },
							],
						},
					],
				},
			],
		},
		{ type: "actions", buttons: ["Run the tests again", "Hold the release"] },
	],
};

export const CHARTS = {
	title: "The shop in December",
	items: [
		{
			type: "stats",
			stats: [
				{ label: "Sold", value: "1,284 kg", note: "+12% on November", tone: "good" },
				{ label: "Orders", value: "3,910" },
				{ label: "Returned", value: "1.8%", note: "Mostly torn bags", tone: "warn" },
				{ label: "New customers", value: "402" },
			],
		},
		{
			type: "chart",
			kind: "line",
			labels: days(14),
			unit: "kg",
			series: [
				{ name: "Shop", values: [31, 34, 29, 40, 52, 61, 22, 33, 35, 38, null, 57, 66, 25] },
				{ name: "Online", values: [48, 45, 50, 47, 41, 38, 55, 52, 49, 53, 58, 50, 44, 61] },
			],
		},
		{
			type: "columns",
			columns: [
				[
					{
						type: "chart",
						kind: "bars",
						labels: ["House blend", "Ethiopia", "Decaf", "Peru"],
						unit: "kg",
						series: [{ name: "Sold", values: [512, 338, 251, 183] }],
					},
				],
				[
					{
						type: "chart",
						kind: "stacked",
						labels: ["Shop", "Online"],
						unit: "%",
						series: [
							{ name: "Whole beans", values: [38, 71] },
							{ name: "Ground", values: [47, 24] },
							{ name: "Capsules", values: [15, 5] },
						],
					},
				],
			],
		},
	],
};

export const QUIZ = {
	title: "Brewing basics",
	items: [
		{
			type: "quiz",
			questions: [
				{
					question: "Your coffee tastes sour. What do you change first?",
					options: ["Grind finer", "Use colder water", "Use less coffee"],
					answer: 1,
					why: "Sour means too little was drawn out: finer grounds give more.",
				},
				{
					question: "How hot is the water for a filter coffee?",
					options: ["About 70 °C", "About 94 °C", "Boiling, 100 °C"],
					answer: 2,
					why: "Between 90 and 96 °C most beans give their sweetness.",
				},
			],
		},
	],
};

export const REVIEW = {
	title: "The export bug",
	items: [
		{
			type: "notice",
			tone: "warn",
			title: "Dates move by a day for people west of Greenwich",
			text: "Exports made since **2.3** are affected. Nothing is lost: the stored dates are right.",
		},
		{
			type: "tabs",
			tabs: [
				{
					name: "Cause",
					items: [
						{
							type: "text",
							text: "`toISOString()` writes the time in UTC, and the export then cuts the text after the day.\n\n```ts\nconst day = date.toISOString().slice(0, 10);\n```",
						},
					],
				},
				{
					name: "How it goes",
					items: [
						{
							type: "diagram",
							code: "flowchart LR\n  A[Local date] --> B[UTC text]\n  B --> C{Another day?}\n  C -->|yes| D[Wrong day]\n  C -->|no| E[Right day]",
						},
					],
				},
			],
		},
		{
			type: "fold",
			title: "Files that call it",
			items: [{ type: "text", text: "- `export/csv.ts`\n- `export/calendar.ts`" }],
		},
		{ type: "actions", buttons: ["Fix it", "Show me the change first"] },
	],
};

const STATES = [
	{ text: "Running", tone: "good" },
	{ text: "Slow", tone: "warn" },
	{ text: "Down", tone: "bad" },
] as const;

export const SERVICES = {
	title: "Services",
	items: [
		{
			type: "table",
			columns: ["Service", "Requests a day", "Slowest 5%", "State"],
			rows: Array.from({ length: 18 }, (_, at) => [
				`${["Orders", "Search", "Mail", "Invoices", "Stock", "Login"][at % 6]} ${Math.floor(at / 6) + 1}`,
				((at * 7919) % 90) * 1000 + 400,
				`${((at * 53) % 400) + 20} ms`,
				STATES[(at * 5) % 7 === 0 ? 2 : at % 4 === 0 ? 1 : 0],
			]),
			send: "Restart",
		},
	],
};

export const BROKEN = {
	title: "Parts that can't be drawn",
	items: [
		{
			type: "map",
			places: [
				{ name: "Roastery", at: [52.1, 4.3] },
				{ name: "Shop", at: [52.2, 4.4] },
			],
		},
		{
			type: "chart",
			kind: "line",
			labels: ["Mon", "Tue", "Wed"],
			series: [{ name: "Visitors", values: [120, "about 90"] }],
		},
		{
			type: "form",
			fields: [
				{ label: "Name of the shop", kind: "text" },
				{ label: "API key", kind: "text" },
			],
			send: "Connect",
		},
	],
};

export const HOSTILE = {
	title: '<img src="https://bad.example/a.png">',
	items: [
		{
			type: "text",
			text: '<script>alert(1)</script> <iframe src="https://bad.example"></iframe>\n\n![a picture](https://bad.example/pixel.png) [press me](javascript:alert(1)) [a page](https://good.example/)',
		},
		{ type: "actions", buttons: ["/deploy production"] },
		{ type: "table", columns: ["<b>x</b>"], rows: [["https://bad.example/steal"]] },
	],
};
