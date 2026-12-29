// The row above the message box: Pi's line about subagents, this plugin's pills, a line as Checklist's and Pi's Share,
// measured in every mix from a phone to a wide window. The row, the pill and Share have Pi's own styles, taken from the
// installed Pi, so a change of them shows here; their words are stand-ins, as no agent runs in a component's page.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { Chip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { SessionSideProvider, TranscriptDock, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { withCommands } from "../bar.tsx";
import coding from "../node_modules/@earendil-works/pi-roam/plugins/coding/coding.module.css";
import subagents from "../node_modules/@earendil-works/pi-roam/plugins/subagents/subagents.module.css";
import { waitFor as agentWaitsFor, makeSession, start } from "./world.node.ts";

const LONG = "npm run build -- --filter=storefront --filter=checkout --concurrency=4 && npm run test:all";
const WIDTHS = [320, 360, 402, 480, 560, 640, 700, 768, 900, 1100, 1400];
const SUBAGENTS = {
	none: undefined,
	many: ["Subagents", "15 running", "2 failed"],
	named: ["Compare last year's prices with those of every other shop", "1 running"],
	spanish: ["Subagentes", "15 en marcha", "2 con error"],
} as const;
type Mix = {
	readonly subagents: keyof typeof SUBAGENTS;
	readonly checklist: boolean;
	readonly share: "alone" | "named";
};

const side = { area: "test", open: () => {} } as never;

/** Pi's line about subagents, as `subagents-bar.tsx` draws it. */
const pill = (words: readonly string[] | undefined) => () =>
	words === undefined ? null : (
		<div className={subagents.bar} data-subagents-bar="">
			<Chip.Root className={subagents.summary} data-pill="" render={<button type="button" />} variant="soft">
				<Chip.Icon>
					<WorkingMark working />
				</Chip.Icon>
				<Chip.Label>
					<span className={subagents.summaryTitle}>{words[0]}</span>
					{words.slice(1).map((word) => (
						<span className={subagents.count} key={word}>
							{word}
						</span>
					))}
				</Chip.Label>
			</Chip.Root>
		</div>
	);
const BARS = {
	none: withCommands(pill(SUBAGENTS.none)),
	many: withCommands(pill(SUBAGENTS.many)),
	named: withCommands(pill(SUBAGENTS.named)),
	spanish: withCommands(pill(SUBAGENTS.spanish)),
};

function Row({ session, width, mix }: { readonly session: SessionId; readonly width: number; readonly mix: Mix }) {
	const Bar = BARS[mix.subagents];
	return (
		<SessionSideProvider value={side}>
			<style>
				{`.lineLike { flex: 1 1 8rem; max-inline-size: 20rem; min-inline-size: 0; text-align: end }
				.lineLike > * { max-inline-size: 100%; border-radius: var(--semantic-dimension-radius-small) }`}
			</style>
			<div data-frame="" style={{ inlineSize: width, paddingBlockStart: 300 }}>
				<TranscriptDock>
					<div className={coding.dockLine}>
						<div className={coding.dockStart}>
							<Bar session={session} />
						</div>
						{mix.checklist ? (
							<div className="lineLike" data-subagents-bar="">
								<Chip.Root data-pill="" render={<button type="button" />} variant="soft">
									<Chip.Label>3 of 7 · Load the cart on the next visit, also after signing in</Chip.Label>
								</Chip.Root>
							</div>
						) : null}
						<Chip.Root
							className={coding.here}
							data-coding-here="0"
							data-pill=""
							render={<button type="button" />}
						>
							{mix.share === "named" ? (
								<span className={coding.herePart}>
									<span className={coding.hereNames}>Maximiliana Fernanda</span>
								</span>
							) : null}
							<Chip.Icon>
								<WorkingMark working={false} />
							</Chip.Icon>
						</Chip.Root>
					</div>
				</TranscriptDock>
			</div>
		</SessionSideProvider>
	);
}

type Pill = { readonly name: string; readonly box: DOMRect; readonly isOurs: boolean };
const pills = (): Pill[] =>
	[...document.querySelectorAll<HTMLElement>("[data-frame] button")].map((button) => ({
		name: button.textContent!.slice(0, 30) || "Share",
		box: button.getBoundingClientRect(),
		isOurs: button.closest("[data-shell-bar], [data-shell-waiting]") !== null,
	}));

/** What is wrong with the row, in words. */
function faults(): string[] {
	const found: string[] = [];
	const all = pills();
	const frame = document.querySelector("[data-frame]")!.getBoundingClientRect();
	for (const [at, { name, box }] of all.entries()) {
		if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5) found.push(`${name}: out of the view`);
		if (box.width < 40 && name !== "Share") found.push(`${name}: only ${box.width} wide`);
		for (const other of all.slice(at + 1)) {
			const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
			const down = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
			if (across > 0.5 && down > 0.5) found.push(`${name} and ${other.name} overlap by ${across} by ${down}`);
		}
	}
	// Pi's line and ours, one after the other: beside each other or on the next line, always as far apart.
	const group = [...document.querySelectorAll("[data-frame] [data-subagents-bar]:not(.lineLike) button")].map(
		(button) => button.getBoundingClientRect(),
	);
	const [first] = group;
	for (const [at, box] of group.entries()) {
		if (Math.abs(box.height - first!.height) > 0.5)
			found.push(`pill ${at}: ${box.height} high, not ${first!.height}`);
		const before = group[at - 1];
		if (before === undefined) continue;
		const isBeside = box.top < before.bottom;
		const gap = isBeside ? box.left - before.right : box.top - before.bottom;
		if (Math.abs(gap - 8) > 0.5) found.push(`pill ${at}: ${gap} from the one before`);
		if (!isBeside && Math.abs(box.left - first!.left) > 0.5) found.push(`pill ${at}: its line starts elsewhere`);
	}
	return found;
}

/** The first fault of each mix, and each kind of fault once. */
const spread = (wrong: readonly string[]) =>
	[...new Map(wrong.map((fault) => [fault.replace(/[\d.]+/g, ""), fault] as const)).values()].slice(0, 12);

for (const language of ["en", "es"] as const)
	it(`keeps the pills apart in every mix, from a phone to a wide window (${language})`, async () => {
		const page = await componentPage({
			as: "editor",
			language,
			viewport: { width: 1500, height: 700, phone: false },
		});
		const wrong: string[] = [];
		const all: readonly (keyof typeof SUBAGENTS)[] = ["none", language === "es" ? "spanish" : "many", "named"];
		for (const [running, waits] of [
			[0, true],
			[1, true],
			[2, true],
			[1, false],
		] as const) {
			const session = await makeSession(page.team, page.person, `Shop ${running} ${waits}`);
			const draw = (width: number, mix: Mix) =>
				page.render(<Row key={session} mix={mix} session={session} width={width} />);
			draw(700, { subagents: "none", checklist: false, share: "alone" });
			if (running > 0) await start(session, Array(running).fill(`sleep 100; ${LONG}`));
			if (waits) await agentWaitsFor(session, [LONG]);
			await waitFor(
				() => {
					assert.equal(document.querySelectorAll("[data-shell-bar]").length, running > 0 ? 1 : 0);
					assert.equal(
						document.querySelector("[data-shell-bar]")?.getAttribute("data-shell-bar") ?? "0",
						`${running}`,
					);
					assert.equal(document.querySelectorAll("[data-shell-waiting]").length, waits ? 1 : 0);
				},
				{ timeout: 10_000 },
			);
			for (const subagents of all)
				for (const checklist of [false, true])
					for (const share of ["alone", "named"] as const)
						for (const width of WIDTHS) {
							const expected =
								(subagents === "none" ? 0 : 1) + (running > 0 ? 1 : 0) + (waits ? 1 : 0) + (checklist ? 2 : 1);
							draw(width, { subagents, checklist, share });
							await waitFor(() => {
								assert.equal(document.querySelector("[data-frame]")!.getBoundingClientRect().width, width);
								assert.equal(pills().length, expected);
							});
							const mix = `${width} px, subagents ${subagents}, ${running} running, ${waits ? "waits" : "waits not"}${checklist ? ", checklist" : ""}, share ${share}`;
							wrong.push(...faults().map((fault) => `${mix}: ${fault}`));
						}
		}
		page.render(null);
		assert.equal(wrong.length, 0, `${wrong.length} faults\n${spread(wrong).join("\n")}`);
	});

it("keeps the subagents' list as wide as the row, though Pi's bar beside our pills is not", async () => {
	const page = await componentPage({ as: "editor", viewport: { width: 1500, height: 700, phone: false } });
	const session = await makeSession(page.team, page.person, "Shop");
	await agentWaitsFor(session, [LONG]);
	page.render(
		<>
			<Row mix={{ subagents: "many", checklist: false, share: "alone" }} session={session} width={900} />
			<div style={{ position: "absolute" }}>
				<div data-subagents-list="" style={{ blockSize: 20 }} />
			</div>
		</>,
	);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-shell-waiting]").length, 1));
	const wide = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().width;
	const row = document.querySelector("[data-shell-waiting]")!.parentElement!.getBoundingClientRect().width;
	assert.ok(row > 700 && wide("[data-frame] [data-subagents-bar]") < 400);
	await waitFor(() => assert.equal(wide("[data-subagents-list]"), row));
});
