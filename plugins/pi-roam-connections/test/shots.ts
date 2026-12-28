// Pictures of the main screens on a throwaway Pi with the tests' Google and Notion, a scripted model and invented names:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder]`. No real service is reached. It fails, once all pictures are taken,
// if something sticks out of its screen or the page reports an error.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { userInfo } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, openPage, owner, PHONE, TEST_MODEL_PROVIDER, within } from "@earendil-works/pi-roam/v1/testing";
import { BEARER, hostOf } from "../added.ts";
import { type ConnectionsId, ConnectionsKind, Mine } from "../contract.ts";
import { idOf } from "../server/added.ts";
import { SECTION } from "../web/section.ts";
import { connecting } from "./connect.ts";
import { CLIENT, FakeGoogle, text } from "./fake-google.ts";
import { FakeWeb } from "./fake-web.ts";
import { ROOT } from "./root.ts";
import { sessions } from "./session.ts";

const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-connections");
await mkdir(folder, { recursive: true });
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const wrong: string[] = [];

const NOTION = "https://mcp.notion.com/mcp";
const MAIL = {
	en: {
		subject: "Offer for the new website, version 2",
		body: "Hello Maria,\n\nhere is the offer with the two changes from Tuesday: the shop comes in the second step, and the texts are yours.\n\nCould you tell me by Friday whether we can start on 11 January?\n\nBest regards,\nAlex",
	},
	es: {
		subject: "Oferta para el nuevo sitio web, versión 2",
		body: "Hola, Maria:\n\nAquí va la oferta con los dos cambios del martes: la tienda queda para el segundo paso y los textos los escribes tú.\n\n¿Me dices antes del viernes si podemos empezar el 11 de enero?\n\nUn saludo,\nAlex",
	},
} as const;
const CLOUDFLARE = "https://mcp.cloudflare.com/mcp";
const RUN = {
	en: "// Adds the A record shop.example.com -> 192.0.2.10",
	es: "// Añade el registro A shop.example.com -> 192.0.2.10",
} as const;
const code = (comment: string) => `${comment}
async () => {
  const { result } = await cloudflare.request({
    method: "POST",
    path: "/zones/0123456789abcdef0123456789abcdef/dns_records",
    body: {
      type: "A",
      name: "shop.example.com",
      content: "192.0.2.10",
      proxied: true,
    },
  });
  return { id: result.id, name: result.name, content: result.content };
}`;
const PAGES = [
	{
		properties: { title: "Kick-off with Brook & Sons" },
		content: "# Decided\n\n- The shop comes **second**\n- Texts by 15 January",
	},
	{ properties: { title: "Open questions" }, content: "1. Who writes the texts?\n2. Which photos may we use?" },
];

for (const [size, viewport, language] of [
	["desktop", DESKTOP, "en"],
	["phone", PHONE, "es"],
] as const) {
	const google = new FakeGoogle();
	const web = new FakeWeb();
	google.install();
	await web.install();
	web.tools = [
		{
			name: "notion-search",
			description: "Search",
			inputSchema: { type: "object", properties: {} },
			annotations: { readOnlyHint: true },
		},
		{
			name: "notion-create-pages",
			description: "Creates pages",
			inputSchema: { type: "object", properties: { pages: { type: "array", items: { type: "object" } } } },
		},
	];
	web.results = {
		"notion-create-pages": {
			pages: PAGES.map((page, at) => ({ ...page, url: `https://www.notion.so/example-${at + 1}` })),
		},
	};
	const page = await openPage(
		{
			plugins: [ROOT, TEST_MODEL_PROVIDER],
			as: owner,
			viewport,
			colorScheme: "light",
			allowWarnings: "pictures only",
			idleMs: 60_000,
		},
		context,
	);
	const { browser, server: t } = page;
	try {
		let place = "" as WorkspaceId;
		let thing = "" as ConnectionsId;
		await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			place = await things.pi({}, ctx);
			const by = { kind: "person", person: page.as.person } as const;
			const made = { workspace: place, name: "Shared connections", input: {}, by };
			thing = (await makeThing(things, ConnectionsKind, made, ctx)).thing;
		}, context);
		const setup = () => ({ google, owner: page.as, place, t, thing });
		const { as, connect } = connecting(setup);
		const { askedOf, chat, says } = sessions(setup);
		const mine = async (address: string, service: "gmail" | "drive" = "gmail") => {
			google.address = address;
			const { failure } = await connect(service, CLIENT.secret, undefined, "page", { mine: true, asItStarts: true });
			assert.equal(failure, undefined);
			return as(page.as, async (ctx) => {
				const all = await until(
					(await ctx.get(Mine, {})).connections,
					(now) =>
						now.some((one) => one.name === address && one.service === service && one.status === "connected"),
					within(address, ctx),
				);
				return all.find((one) => one.name === address)!.account;
			});
		};
		const shot = async (name: string) => {
			await wait(600);
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				await wait(250);
				const out = await browser.evaluate<string[]>(`(() =>
					[...document.querySelectorAll('[role=dialog] *, [data-request] *')]
						.filter((each) => {
							const { left, right, width } = each.getBoundingClientRect();
							return width > 1 && (right > innerWidth + 1 || left < -1);
						})
						.map((each) => each.outerHTML.slice(0, 140)))()`);
				if (out.length > 0) wrong.push(`${size} ${scheme} ${name} sticks out: ${out.slice(0, 3).join(" ")}`);
				// The owner of a test's Pi has the name of this machine's account: none of it in a picture.
				await browser.evaluate(`(() => {
					for (const each of document.querySelectorAll("[role=dialog] *, header *, nav *"))
						if (each.childElementCount === 0 && each.textContent === ${JSON.stringify(userInfo().username.slice(0, 1).toUpperCase())}) each.textContent = "A";
					const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
					while (texts.nextNode()) {
						const { data } = texts.currentNode;
						const said = data.replace(new RegExp(${JSON.stringify(userInfo().username)}, "gi"), "Alex");
						// Written anew, the message box would lose its caret.
						if (said !== data) texts.currentNode.data = said;
					}
				})()`);
				await browser.screenshot(join(folder, `${size}-${scheme}-${name}.png`));
			}
			await browser.colorScheme("light");
		};
		/** Until the page says `words`; a picture of what it says instead, when it doesn't. */
		const says_ = async (words: string) => {
			for (let tries = 0; tries < 80; tries++) {
				if (await browser.evaluate<boolean>(`document.body.innerText.includes(${JSON.stringify(words)})`)) return;
				await wait(250);
			}
			await browser.screenshot(join(folder, `${size}-failed.png`));
			throw new Error(`${size}: the page never said ${words}`);
		};
		const press = (words: string) =>
			browser.evaluate(
				`[...document.querySelectorAll("button")].find((each) => each.textContent === ${JSON.stringify(words)}).click()`,
			);
		const pageOf = (...pieces: string[]) =>
			page.open(`/at/w/${place}?modal=pi.chrome.me/${[SECTION, ...pieces].join("/")}`);
		await browser.call("Emulation.setUserAgentOverride", {
			userAgent: await browser.evaluate<string>("navigator.userAgent"),
			acceptLanguage: language,
		});

		await pageOf();
		await says_(language === "es" ? "Aún no hay nada conectado" : "Nothing connected yet");
		await shot("1-first");
		const asking = await chat(
			page.as,
			false,
			`return await tools.mcp__edgardo_connections__connect({ service: "Gmail" });`,
		);
		await says(page.as, asking);
		await page.open(`/at/w/${asking}`);
		await says_(language === "es" ? "Tu agente quiere usar Gmail" : "Your agent would like to use Gmail");
		await shot("9-ask-service");
		await press(language === "es" ? "Conectar Gmail" : "Connect Gmail");
		await says_(language === "es" ? "¿Quién puede usar esta cuenta?" : "Who may use this account?");
		await shot("10-ask-choice");
		const request = await askedOf(page.as);
		google.address = "alex@example.com";
		const asked = { mine: true, asItStarts: true, asked: request };
		assert.equal((await connect("gmail", CLIENT.secret, undefined, "page", asked)).failure, undefined);
		await says_("Done.");
		await shot("11-ask-done");
		await pageOf();
		const account = await mine("alex@example.com");
		await mine("office@example.com");
		await as(page.as, async (ctx) => {
			const own = await ctx.get(Mine, {});
			const service = idOf(NOTION);
			const notion = { service, title: "Notion", url: NOTION, from: "", signIn: "none", header: BEARER } as const;
			await own.add(notion, ctx);
			const { signIn } = own;
			if (signIn.value) await own.seen({ id: signIn.value.id }, ctx);
			await until(
				own.connections,
				(all) => all.some((one) => one.service === service && one.status === "connected"),
				within(hostOf(NOTION), ctx),
			);
		});
		await says_("alex@example.com");
		await shot("2-connected");
		await pageOf("connect", "drive");
		await says_(language === "es" ? "¿Quién puede usar esta cuenta?" : "Who may use this account?");
		await shot("3-connect");
		google.address = "alex@example.com";
		const sending = await connect("gmail", CLIENT.secret, undefined, "send", { mine: true, account });
		assert.equal(sending.failure, undefined);
		await pageOf("service", "gmail");
		await says_(language === "es" ? "Enviar correos" : "Send mail");
		await shot("4-rules");

		const send = JSON.stringify({ account: "alex@example.com", to: ["maria@example.com"], ...MAIL[language] });
		const mail = await chat(page.as, false, `return await tools.mcp__edgardo_gmail__send_message(${send});`);
		await says(page.as, mail);
		await page.open(`/at/w/${mail}`);
		await says_(MAIL[language].subject);
		await shot("5-send");
		assert.equal(google.sent.length, 0, "nothing goes out before the yes");

		const query = "from:maria@example.com after:2026/12/01";
		const search = `return await tools.mcp__edgardo_gmail__search_threads(${JSON.stringify({ query })});`;
		const read = `return await tools.mcp__edgardo_gmail__get_thread({ threadId: "t1" });`;
		const one = {
			id: "18f3c2a7d95e41b0",
			subject: `Re: ${MAIL[language].subject}`,
			sender: "maria@example.com",
			date: "2026-12-22T09:30:00Z",
		};
		google.answers = [text(JSON.stringify({ threads: [{ id: "t1", messages: [one] }] })), text("The mail")];
		const reading = await chat(page.as, false, search, read);
		await says(page.as, reading);
		await page.open(`/at/w/${reading}`);
		await says_(query);
		await shot("6-search");
		await press(language === "es" ? "Permitir una vez" : "Allow once");
		await says_("Done.");
		await says(page.as, reading);
		await says_(one.subject);
		await shot("7-read");

		const create = `mcp__edgardo_notion_${idOf(NOTION).slice(-4)}__notion_create_pages`;
		const notes = await chat(
			page.as,
			false,
			`return await tools.${create}({ account: "Notion", pages: ${JSON.stringify(PAGES)} });`,
		);
		await says(page.as, notes);
		await page.open(`/at/w/${notes}`);
		await says_("Kick-off with Brook & Sons");
		await shot("8-ask");

		web.scopes = ["user:read"];
		await pageOf();
		const connectAt = language === "es" ? "Conectar Cloudflare" : "Connect Cloudflare";
		await browser.wait(`document.querySelector('button[aria-label="${connectAt}"]') !== null`);
		await browser.evaluate(`document.querySelector('button[aria-label="${connectAt}"]').click()`);
		await says_(language === "es" ? "Pi solo pide leer" : "Pi asks to read only");
		await shot("14-cloudflare");
		web.open = true;
		const execute = { name: "execute", description: "Runs", inputSchema: { type: "object", properties: {} } };
		web.tools = [...web.tools, execute];
		const service = idOf(CLOUDFLARE);
		await as(page.as, async (ctx) => {
			const own = await ctx.get(Mine, {});
			const added = {
				service,
				title: "Cloudflare",
				url: CLOUDFLARE,
				from: "",
				signIn: "none",
				header: BEARER,
			} as const;
			await own.add(added, ctx);
			await until(
				own.connections,
				(all) => all.some((one) => one.service === service && one.status === "connected"),
				within(hostOf(CLOUDFLARE), ctx),
			);
		});
		const args = { account: "Cloudflare", code: code(RUN[language]) };
		const run = await chat(
			page.as,
			false,
			`return await tools.mcp__edgardo_cloudflare_${service.slice(-4)}__execute(${JSON.stringify(args)});`,
		);
		await says(page.as, run);
		await page.open(`/at/w/${run}`);
		await says_("shop.example.com");
		await shot("15-cloudflare-run");

		const empty = await chat(page.as, false);
		await page.open(`/at/w/${empty}`);
		await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]") !== null`);
		await browser.type(
			"[data-composer-field] [contenteditable]",
			language === "es" ? "Busca la oferta en @gm" : "Find the offer in @gm",
		);
		await says_(language === "es" ? "Solo para ti" : "Only for you");
		await shot("12-at");
		await browser.call("Input.dispatchKeyEvent", {
			type: "rawKeyDown",
			key: "Enter",
			code: "Enter",
			windowsVirtualKeyCode: 13,
		});
		await browser.call("Input.dispatchKeyEvent", {
			type: "keyUp",
			key: "Enter",
			code: "Enter",
			windowsVirtualKeyCode: 13,
		});
		await says_("@Gmail alex@example.com");
		await shot("13-at-picked");
		if (page.browser.errors.length > 0) wrong.push(`${size}: ${page.browser.errors.join("\n")}`);
	} finally {
		await page.close(context);
		google.uninstall();
		web.uninstall();
	}
}
assert.deepEqual(wrong, []);
console.log(folder);
