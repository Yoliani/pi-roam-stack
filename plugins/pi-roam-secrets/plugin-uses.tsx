// The plugins on a key's page: those that asked for it or may read it, each with a switch. A plugin that never asked
// isn't listed: nothing would be served by allowing it.

import { Text } from "@earendil-works/elanor-react";
import { ErrorLine, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import type { HeldKeys } from "./key-list.tsx";
import { messages } from "./messages.ts";
import type { KeyRow, PluginUse } from "./own.ts";
import styles from "./secrets.module.css";

export function Plugins({ held, row }: { readonly held: HeldKeys; readonly row: KeyRow }) {
	const { t } = useMessages(messages);
	const { overlap, error } = useAction(held);
	const [read, setRead] = useState<{ readonly rev: number; readonly uses: readonly PluginUse[] }>();
	const { plain } = held;
	const load = useCallback(async () => {
		const done = await overlap((ctx) => plain.plugins({ key: row.key }, ctx));
		if (done.kind === "done")
			setRead((before) => (before !== undefined && before.rev > done.value.rev ? before : done.value));
	}, [overlap, plain, row.key]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again with each change of the key, a permission too.
	useEffect(() => void load(), [load, row.rev]);
	const uses = read?.uses;
	return (
		<section aria-label={t("plugins")} className={styles.where} data-secrets-plugins="">
			<h3 className={styles.label}>{t("plugins")}</h3>
			{uses === undefined || uses.length === 0 ? (
				// Its place is kept while it loads: nothing below jumps under a press.
				<Text className={styles.muted}>{uses === undefined ? "\u00a0" : t("pluginsNone")}</Text>
			) : (
				<>
					<Text className={styles.muted}>{t("pluginsNote")}</Text>
					<RowList>
						{uses.map((use) => (
							<Use
								held={held}
								key={use.plugin}
								onChanged={load}
								// Both are on the page: the older of the two is what the person saw.
								rev={Math.min(read?.rev ?? 0, row.rev)}
								row={row}
								use={use}
							/>
						))}
					</RowList>
				</>
			)}
			<ErrorLine text={error} />
		</section>
	);
}

function Use({
	held,
	row,
	rev,
	use,
	onChanged,
}: {
	readonly held: HeldKeys;
	readonly row: KeyRow;
	readonly rev: number;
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
				disabled={action.pending}
				label={title ?? plugin}
				onChange={async (on) => {
					const at = { key: row.key, plugin };
					setChanged(false);
					const done = await action.run((ctx) =>
						on ? held.plain.extend({ ...at, rev }, ctx) : held.plain.disallow(at, ctx),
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
