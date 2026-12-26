// Whether some conversation of the session runs on a model that can't see pictures.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Host,
	type PiRoamPrincipal,
	type RegistryValue,
	reportError,
	until,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import type { SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { takesPictures } from "./choose.ts";
import type { ModelRef } from "./contract.ts";

const keyOf = ({ provider, model }: ModelRef) => `${provider}\n${model}`;

export class Blindness {
	readonly #settings: RegistryValue<SessionSettings | undefined | null>;
	readonly #host: Host<PiRoamPrincipal>;
	/** Whether each model met so far sees pictures. */
	readonly #sees = new Map<string, boolean>();
	readonly #followers = new Set<() => void>();

	constructor(settings: RegistryValue<SessionSettings | undefined | null>, host: Host<PiRoamPrincipal>) {
		this.#settings = settings;
		this.#host = host;
	}

	/** Whether a model in use is known not to see. */
	any(): boolean {
		return this.#inUse().some((choice) => this.#sees.get(keyOf(choice)) === false);
	}

	/**
	 * Looks up the models in use it doesn't know, then tells the followers. One that can't be read stays unknown: no
	 * tool because of it.
	 */
	async learn(workspace: WorkspaceId, context: Context): Promise<void> {
		const unknown = this.#inUse().filter((choice) => !this.#sees.has(keyOf(choice)));
		if (unknown.length > 0)
			await this.#host.root(async (ctx) => {
				const list = await ctx.get(SessionModels, { workspace, agents: "own" });
				await until(list.complete, (complete) => complete, ctx);
				for (const choice of unknown) {
					const { provider, model } = choice;
					try {
						this.#sees.set(keyOf(choice), takesPictures(await list.definition!({ provider, model }, ctx)));
					} catch {
						ctx.abortSignal?.throwIfAborted();
					}
				}
			}, context);
		for (const tell of [...this.#followers]) tell();
	}

	/** Calls `refresh` once `any` answers something else than now; answers the stop. */
	follow(refresh: () => void, workspace: WorkspaceId): () => void {
		const given = this.any();
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		const tell = () => {
			if (this.any() === given || !this.#followers.delete(tell)) return;
			refresh();
		};
		this.#followers.add(tell);
		const learn = () => this.learn(workspace, context);
		const failed = (error: unknown) => {
			if (context.abortSignal?.aborted !== true) reportError("vision: the session's models", error, context);
		};
		this.#settings
			.watch(context)
			.then((watch) => {
				watch.start(async () => learn().catch(failed));
				return learn();
			})
			.catch(failed);
		return () => {
			this.#followers.delete(tell);
			cancel("the part was given again");
		};
	}

	#inUse(): readonly ModelChoice[] {
		const settings = this.#settings.value;
		if (settings?.known !== true) return [];
		const own = [...settings.conversations.values()].filter(({ archived }) => archived !== true);
		return [settings.model, ...own.map(({ model }) => model)].filter((model) => model != null);
	}
}
