// The harnesses' own lists of their models, each printed by a command that starts no session and sends no prompt
// (`list` in `harnesses.ts`), and how each is read. Of what Claude Code answers, only its models are looked at.

import { asList, asRecord, asText, type Json } from "../acp/acp.ts";
import type { Launch } from "../acp/launch.ts";
import { withLoginPath } from "../acp/launch.ts";
import { commandVariable, HARNESSES, type HarnessId, listVariable } from "../harnesses.ts";
import { groupsOf, type Listed, levelOf, levelsOf, type OwnModel, type Speed, traitsOf } from "./models.ts";

/** How long a harness may take, how long the second time after it was too slow, and how much it may print. */
const LIST_MS = 30_000;
const AGAIN_MS = 60_000;
const PRINTED_MAX = 16_000_000;

/** The shell command that lists `harness`'s models; `undefined`: a command of the person's own replaces it, without a list. */
export function listCommand(harness: HarnessId): string | undefined {
	const own = process.env[listVariable(harness)]?.trim();
	if (own) return own;
	return process.env[commandVariable(harness)]?.trim() ? undefined : HARNESSES[harness].list;
}

/** `holds`: `sure`, the list says which models the account has; `more`, it may hold others; none: nothing speaks for that. */
export type List = { readonly models: readonly OwnModel[]; readonly holds?: "sure" | "more" };

/** It took too long. */
class TooLate extends Error {}

/**
 * What `harness` lists through `launch`; rejects when it lists nothing. One that was too slow is asked once more, with more
 * time: a busy machine may be the reason, and a list that failed isn't asked for again for a while.
 */
export async function listModels(harness: HarnessId, launch: Launch, folder: string): Promise<List> {
	const command = listCommand(harness);
	if (command === undefined) return { models: [] };
	try {
		return await listed(harness, command, launch, folder, LIST_MS);
	} catch (error) {
		if (!(error instanceof TooLate)) throw error;
		return listed(harness, command, launch, folder, AGAIN_MS);
	}
}

async function listed(
	harness: HarnessId,
	command: string,
	launch: Launch,
	folder: string,
	within: number,
): Promise<List> {
	const printed: string[] = [];
	let size = 0;
	const out = new TextDecoder();
	const pipe = await launch(withLoginPath(["/bin/sh", "-c", command]), folder, {
		stdout: (bytes) => {
			size += bytes.length;
			if (size <= PRINTED_MAX) printed.push(out.decode(bytes, { stream: true }));
			else pipe?.close();
		},
		stderr: () => {},
	});
	pipe.closeStdin();
	let isLate = false;
	const late = setTimeout(() => {
		isLate = true;
		pipe.close();
	}, within);
	const how = await pipe.exited.finally(() => clearTimeout(late));
	if (isLate) throw new TooLate(`${HARNESSES[harness].title} listed no models (too late)`);
	if (how !== "exit 0") throw new Error(`${HARNESSES[harness].title} listed no models (${how})`);
	const text = printed.join("");
	const list = { models: READ[harness](text), ...(harness === "devin" && devinHolds(text)) };
	if (list.models.length === 0) throw new Error(`${HARNESSES[harness].title} listed no models`);
	return list;
}

const model = (id: string, name: string, more: Partial<OwnModel> = {}): OwnModel => ({
	id,
	name,
	window: 0,
	seen: 0,
	...more,
});
const size = (value: unknown) => (typeof value === "number" && value > 0 ? Math.round(value) : 0);
const words = (value: unknown) => (Array.isArray(value) ? value.map(asText) : []);

const grouped = (harness: HarnessId, listed: readonly Listed[]): OwnModel[] =>
	groupsOf(harness, listed).map((group) =>
		model(group.id, group.name, { efforts: [], speeds: [], ...traitsOf(group) }),
	);

/** Each harness's list as it prints it. */
export const READ: Readonly<Record<HarnessId, (printed: string) => OwnModel[]>> = {
	// An answer to `initialize`, among other lines.
	"claude-code": (printed) => {
		const answers = printed.split("\n").flatMap((line): Json[] => {
			try {
				const { type, response } = asRecord(JSON.parse(line));
				return type === "control_response" ? [asRecord(asRecord(response).response)] : [];
			} catch {
				return [];
			}
		});
		return asList(answers[0]?.models)
			.filter(({ value }) => asText(value) !== "" && value !== "default")
			.map((one) => {
				const efforts = one.supportsEffort === true ? levelsOf(words(one.supportedEffortLevels)) : [];
				const fast: Speed = { id: "fast", name: "Fast", about: "", times: 0, efforts };
				return model(asText(one.value), asText(one.displayName) || asText(one.value), {
					efforts,
					speeds: one.supportsFastMode === true ? [fast] : [],
				});
			});
	},
	codex: (printed) =>
		asList(asRecord(JSON.parse(printed)).models)
			.filter(({ slug, visibility }) => asText(slug) !== "" && visibility !== "hide")
			.map((one) => {
				const efforts = levelsOf(asList(one.supported_reasoning_levels).map(({ effort }) => asText(effort)));
				const first = levelOf(asText(one.default_reasoning_level));
				return model(asText(one.slug), asText(one.display_name) || asText(one.slug), {
					efforts,
					...(first !== undefined && efforts.includes(first) && { first }),
					window: size(one.context_window),
					speeds: asList(one.service_tiers).flatMap(({ id, name, description }): Speed[] => {
						// Codex's adapter names its `priority` tier `fast`, and knows no others.
						const speed = id === "priority" ? "fast" : asText(id);
						return speed === "fast" || speed === "ultrafast"
							? [{ id: speed, name: asText(name) || speed, about: asText(description), times: 0, efforts }]
							: [];
					}),
				});
			}),
	// Its running service tells efforts; its plain list only names.
	opencode: (printed) => {
		if (!printed.trimStart().startsWith("{"))
			return printed
				.split("\n")
				.map((line) => line.trim())
				.filter((line) => /^[^\s/]+\/\S+$/.test(line))
				.map((id) => model(id, id));
		return asList(asRecord(JSON.parse(printed)).data)
			.filter(({ enabled, id, providerID }) => enabled !== false && asText(id) !== "" && asText(providerID) !== "")
			.map((one) =>
				model(
					`${asText(one.providerID)}/${asText(one.id)}`,
					`${asText(one.providerID)} / ${asText(one.name) || asText(one.id)}`,
					{
						efforts: levelsOf(asList(one.variants).map(({ id }) => asText(id))),
						window: size(asRecord(one.limit).context),
						speeds: [],
					},
				),
			);
	},
	antigravity: (printed) =>
		grouped(
			"antigravity",
			printed.split("\n").flatMap((line) => {
				const [, value, name] = /^(\S+)\t+(.+)$/.exec(line.trim()) ?? [];
				return value === undefined || name === undefined ? [] : [{ value, name }];
			}),
		),
	devin: (printed) => {
		const { holds } = devinHolds(printed);
		return grouped(
			"devin",
			devinVariants(printed)
				.filter((one) => holds === "more" || isInPlan(one))
				.map(({ model_uid, label, cost_summary }) => ({
					value: asText(model_uid),
					name: asText(label) || asText(model_uid),
					price: Number(/\$([\d.]+) \/ 1M Output/.exec(asText(cost_summary))?.[1] ?? 0),
				})),
		);
	},
};

const devinVariants = (printed: string): Json[] =>
	asList(asRecord(JSON.parse(printed)).families).flatMap(({ variants }) => asList(variants));

/**
 * Devin lists every model it knows. On a free plan (3000.18.13) the two its session offered, and no other of 1,801, had
 * the size of their context and a cost tier. Not documented: where no model has them, the list may hold more than the plan.
 */
const isInPlan = ({ cost_tier, max_context_tokens }: Json): boolean =>
	cost_tier !== undefined || max_context_tokens !== undefined;
const devinHolds = (printed: string): { readonly holds: "sure" | "more" } => ({
	holds: devinVariants(printed).some(isInPlan) ? "sure" : "more",
});
