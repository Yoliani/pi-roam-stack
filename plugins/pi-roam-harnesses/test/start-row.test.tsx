// The row on New that says who works, in a page of a real browser: it stands still while what a harness may do is asked.
// roam-test: server test/fake-harnesses.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { Composer } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { HarnessProvider } from "../engine/contract.ts";

const PIS = "pis" as ProviderId;
const model = (id: string) => ({ model: id as ModelId, name: id, reasoning: false, thinkingLevels: [] });
const rowsOf = (provider: ProviderId) =>
	[
		{ provider: PIS, name: "Everyday", providerName: "Everyday", models: [model("small")] },
		{
			provider,
			name: "Agent harnesses",
			providerName: "Agent harnesses",
			models: [model("claude-code"), model("codex")],
		},
	] as unknown as readonly ProviderRows[];

/** A start screen's message box, with Pi's picker as the plugin draws it and the row under it. */
function New({ workspace, provider }: { readonly workspace: WorkspaceId; readonly provider: ProviderId }) {
	const [value, setValue] = useState<ModelChoice>({ provider: PIS, model: "small" as ModelId, thinking: "off" });
	const [rows] = useState(() => rowsOf(provider));
	return (
		<div data-coding-start-composer="">
			<Composer
				draft="new"
				footer={
					<ModelPicker
						addProvidersAt={workspace}
						models={rows}
						onChange={setValue}
						value={value}
						variant="ghost"
					/>
				}
				send={async () => undefined}
				where={{ workspace }}
			/>
		</div>
	);
}

const choice = (id: string) => document.querySelector<HTMLElement>(`[data-harness-choice=${id}]`);
const chosen = () =>
	document.querySelector<HTMLElement>("[data-harness-choice][aria-pressed=true]")?.dataset.harnessChoice;
const level = () => document.querySelector("[data-composer-footer] [data-harness-level]");

it("stands still while what a harness may do is asked, so a press right after lands on what it was aimed at", async () => {
	const page = await componentPage({
		as: "admin",
		expectErrors:
			"Pi's advice on a read that only a harness with known models uses; with those the row has its height",
	});
	const provider = (await page.make(HarnessProvider)) as string as ProviderId;
	page.render(<New provider={provider} workspace={page.team} />);
	await waitFor(() => assert.equal(chosen(), "pi"));
	await page.loaded();
	page.frames.gate("new-permission");
	await page.user.click(choice("codex")!);
	await waitFor(() => assert.equal(chosen(), "codex"));
	await waitFor(() => assert.ok(page.frames.held().length > 0));
	assert.ok(level() === null, "not known yet, and not said");
	const early = choice("pi")!.getBoundingClientRect().top;
	page.frames.release();
	await waitFor(() => assert.ok(level() !== null));
	await page.loaded();
	assert.equal(choice("pi")!.getBoundingClientRect().top, early);
	await page.user.click(choice("pi")!);
	await waitFor(() => assert.equal(chosen(), "pi"));
});
