// For other plugins' server code: asking for one of the owner's keys. Copy this file into your plugin as it is: it needs
// only Pi Roam's API, and Secrets need not be installed for your plugin to load. The README has an example.
//
// Who asks is what Pi says of the contribution made here, never a name given by the caller. The registry's composed
// value holds nothing, so that no other plugin gets at a reader or at what waits for one.

import { type Context, type FacetSelf, PluginError, plugin, type WorkspaceId } from "@earendil-works/pi-roam/v1";

const secrets = plugin("edgardo.secrets");

/** One key asked for. */
export type KeyWish = {
	/** Its name as an environment variable, by the service's own convention, such as `REPLICATE_API_TOKEN`. */
	readonly name: string;
	/** What your plugin needs it for, in one short plain sentence the owner reads. */
	readonly why: string;
	/** The project, or a session or place in it, your plugin acts for. Left out: only a key for everywhere counts. */
	readonly workspace?: WorkspaceId;
};

export type SecretsReader = {
	/**
	 * The key's value, or `undefined`: there is none, or the owner didn't allow it (the same answer on purpose). Ask each
	 * time you need it, use it at once, and keep it nowhere: not in state, a table, a log or an error.
	 */
	read(wish: KeyWish, context: Context): Promise<string | undefined>;
	/**
	 * Asks the owner with a card in their Inbox. `asked`: it waits for them; read again when you next need the key.
	 * `allowed`: read it. `declined`: they said no or took it back; they can still allow it on the key's page.
	 */
	request(wish: KeyWish, context: Context): Promise<"asked" | "allowed" | "declined">;
};

/** Where a plugin takes its reader; `undefined` while Secrets isn't running. */
export type ReaderSeat = { readonly take: (reader: SecretsReader | undefined) => void };

export const SecretsReaders = secrets.registry<ReaderSeat, object>("readers", { version: 1 });

/** How long a call waits for Secrets to start, in ms. */
const START_MS = 10_000;

/** Your plugin's reader. Call it once, in your server facet's setup: `const keys = secretsReader(self)`. */
export function secretsReader(self: Pick<FacetSelf, "contribute">): SecretsReader {
	let reader: SecretsReader | undefined;
	const waiting = new Set<() => void>();
	self.contribute(SecretsReaders, {
		take: (next) => {
			reader = next;
			if (next !== undefined) for (const go of waiting) go();
		},
	});
	const now = async (context: Context): Promise<SecretsReader> => {
		if (reader === undefined)
			await new Promise<void>((done, stopped) => {
				const signal = context.abortSignal;
				const end = () => {
					clearTimeout(timer);
					waiting.delete(end);
					signal?.removeEventListener("abort", end);
					if (signal?.aborted) stopped(signal.reason);
					else done();
				};
				const timer = setTimeout(end, START_MS);
				waiting.add(end);
				signal?.addEventListener("abort", end, { once: true });
				if (signal?.aborted) end();
			});
		if (reader === undefined) throw new PluginError(secrets.id("off"), "secrets: the Secrets plugin isn't running");
		return reader;
	};
	return {
		read: async (wish, context) => (await now(context)).read(wish, context),
		request: async (wish, context) => (await now(context)).request(wish, context),
	};
}
