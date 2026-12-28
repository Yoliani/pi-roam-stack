// The plugins on a key's page: those that asked for it or may read it, each with a switch. A plugin that never asked
// isn't listed: nothing would be served by allowing it.

import { Button, Text } from "@earendil-works/elanor-react";
import { ErrorLine, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import type { HeldKeys } from "./key-list.tsx";
import { messages } from "./messages.ts";
import type { KeyRow, PluginUse } from "./own.ts";
import styles from "./secrets.module.css";

/** What a key's page knows of its plugins: `read` with the count it is of; `error`: why it can't be read again. */
export type PluginList = {
	readonly read: { readonly rev: number; readonly uses: readonly PluginUse[] } | undefined;
	readonly error: string | undefined;
	readonly load: () => Promise<void>;
};

/** The plugins of `row`, read again with each change of the key: a permission is one. */
export function usePlugins(held: HeldKeys, row: KeyRow): PluginList {
	const { overlap, error } = useAction(held);
	const [read, setRead] = useState<PluginList["read"]>();
	const { plain } = held;
	const load = useCallback(async () => {
		const done = await overlap((ctx) => plain.plugins({ key: row.key }, ctx));
		if (done.kind === "done")
			setRead((before) => (before !== undefined && before.rev > done.value.rev ? before : done.value));
	}, [overlap, plain, row.key]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `rev` says that something changed.
	useEffect(() => void load(), [load, row.rev]);
	return { read, error, load };
}

export function Plugins({
	held,
	row,
	list: { read, error, load },
	mayWiden,
}: {
	readonly held: HeldKeys;
	readonly row: KeyRow;
	readonly list: PluginList;
	/** Whether one more can be allowed: all that touches is on the page. */
	readonly mayWiden: boolean;
}) {
	const { t } = useMessages(messages);
	const uses = read?.uses;
	return (
		<section aria-label={t("plugins")} className={styles.where} data-secrets-plugins="">
			<h3 className={styles.label}>{t("plugins")}</h3>
			{uses === undefined || uses.length === 0 ? (
				// Its place is kept while it loads: nothing below jumps under a press.
				error !== undefined && uses === undefined ? null : (
					<Text className={styles.muted}>{uses === undefined ? "\u00a0" : t("pluginsNone")}</Text>
				)
			) : (
				<>
					<Text className={styles.muted}>{t("pluginsNote")}</Text>
					<RowList>
						{uses.map((use) => (
							<Use held={held} key={use.plugin} mayWiden={mayWiden} onChanged={load} row={row} use={use} />
						))}
					</RowList>
				</>
			)}
			{error === undefined ? null : (
				<>
					<Text>{t("pluginsUnread")}</Text>
					<ErrorLine text={error} />
					<Button
						className={styles.choice}
						data-secrets-plugins-again=""
						hierarchy="secondary"
						onClick={() => void load()}
					>
						{t("again")}
					</Button>
				</>
			)}
		</section>
	);
}

function Use({
	held,
	row,
	mayWiden,
	use,
	onChanged,
}: {
	readonly held: HeldKeys;
	readonly row: KeyRow;
	readonly mayWiden: boolean;
	readonly use: PluginUse;
	readonly onChanged: () => Promise<void>;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [changed, setChanged] = useState(false);
	const error = changed ? t("keyChanged") : action.error;
	const { plugin, title, why, allowed, readAt } = use;
	const words = [
		title === null ? t("pluginGone") : plugin,
		why,
		...(allowed && readAt > 0 ? [t("pluginRead", readAt)] : []),
	].filter((each) => each !== "");
	return (
		<>
			<SwitchRow
				checked={allowed}
				data={{ "data-secrets-plugin": plugin }}
				description={words.join(" · ")}
				disabled={action.pending || (!allowed && !mayWiden)}
				label={title ?? plugin}
				onChange={async (on) => {
					const at = { key: row.key, plugin };
					setChanged(false);
					const done = await action.run((ctx) =>
						on ? held.plain.extend({ ...at, rev: row.rev }, ctx) : held.plain.disallow(at, ctx),
					);
					if (done.kind === "done" && done.value?.kind === "changed") setChanged(true);
					if (done.kind === "done") await onChanged();
				}}
			/>
			{error === undefined ? null : (
				<li>
					<ErrorLine text={error} />
				</li>
			)}
		</>
	);
}
