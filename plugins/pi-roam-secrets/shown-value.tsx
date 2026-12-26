// A key's value on its page: hidden until Show, and hidden again after 30 seconds, when the page is left or when its tab
// goes out of sight. A row of the page's list. Copy asks for the value and hands it to the clipboard without showing it.

import { Button } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useState } from "react";
import type { HeldKeys } from "./key-list.tsx";
import { messages } from "./messages.ts";
import styles from "./secrets.module.css";

/** How long a value shows, and how long a copy says that it worked. */
export const SHOWN_MS = 30_000;
const COPIED_MS = 2_000;

export function ShownValue({
	held,
	row,
}: {
	readonly held: HeldKeys;
	readonly row: { readonly key: string; readonly name: string };
}) {
	const { t } = useMessages(messages);
	const showing = useAction(held);
	const copying = useAction(held);
	const [value, setValue] = useState<string>();
	const [copied, setCopied] = useState<"yes" | "no">();
	// Before the value is painted: from then on it always has something that hides it.
	useLayoutEffect(() => {
		if (value === undefined) return;
		const hide = () => setValue(undefined);
		const away = () => {
			if (document.visibilityState === "hidden") hide();
		};
		const timer = setTimeout(hide, SHOWN_MS);
		document.addEventListener("visibilitychange", away);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", away);
		};
	}, [value]);
	useEffect(() => {
		if (copied !== "yes") return;
		const timer = setTimeout(() => setCopied(undefined), COPIED_MS);
		return () => clearTimeout(timer);
	}, [copied]);

	const read = async (ctx: Context) => (await held.plain.read({ key: row.key }, ctx)).value;
	const show = async () => {
		if (value !== undefined) return setValue(undefined);
		const done = await showing.run(read);
		// Asked for, but out of sight by now: ask again.
		if (done.kind === "done" && document.visibilityState !== "hidden") setValue(done.value);
	};
	const copy = async () => {
		setCopied(undefined);
		const done = await copying.run((ctx) => toClipboard(read(ctx)));
		if (done.kind === "done") setCopied(done.value ? "yes" : "no");
	};
	return (
		<>
			<ValueRow
				control={
					<span className={styles.acts}>
						{value === undefined ? (
							<span className={styles.dots}>
								<span aria-hidden="true">••••••••</span>
							</span>
						) : null}
						<Button
							data-secrets-show=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => void show()}
							pending={showing.pending}
						>
							{value === undefined ? t("show") : t("hide")}
						</Button>
						<Button
							data-secrets-copy=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => void copy()}
							pending={copying.pending}
						>
							{copied === "yes" ? t("copied") : t("copy")}
						</Button>
					</span>
				}
				label={t("value")}
			/>
			<li className={styles.under}>
				{value === undefined ? null : (
					<>
						<pre className={styles.shown} data-secrets-shown="">
							{value}
						</pre>
						<span className={styles.muted}>{t("hidesSoon")}</span>
					</>
				)}
				<output className={styles.heard}>{copied === "yes" ? t("copied") : ""}</output>
				<ErrorLine text={copied === "no" ? t("notCopied") : (showing.error ?? copying.error)} />
			</li>
		</>
	);
}

/** Puts `value` on the clipboard once it is there; whether the browser let it. A failed read is thrown. */
async function toClipboard(value: Promise<string>): Promise<boolean> {
	// Safari takes only what is handed over during the press, so the value comes as a promise. Without https the page
	// has no clipboard at all.
	const written = navigator.clipboard
		?.write([new ClipboardItem({ "text/plain": value.then((text) => new Blob([text], { type: "text/plain" })) })])
		.then(
			() => true,
			() => false,
		);
	await value;
	return (await written) ?? false;
}
