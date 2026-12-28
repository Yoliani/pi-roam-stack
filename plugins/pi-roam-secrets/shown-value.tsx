// A value on its page, a key's or one part of a login or a note: hidden until Show, and hidden again after 30 seconds, when the page is left or when its tab
// goes out of sight. A row of the page's list. Copy asks for the value and hands it to the clipboard without showing it.

import { Button } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useState } from "react";
import type { HeldItems, HeldKeys } from "./key-list.tsx";
import { messages } from "./messages.ts";
import styles from "./secrets.module.css";

/** How long a value shows, and how long a copy says that it worked. */
export const SHOWN_MS = 30_000;
const COPIED_MS = 2_000;

/** Runs `hide` after 30 seconds, or as the tab goes out of sight; the answer ends that. */
export function hidesSoon(hide: () => void): () => void {
	const away = () => {
		if (document.visibilityState === "hidden") hide();
	};
	const timer = setTimeout(hide, SHOWN_MS);
	document.addEventListener("visibilitychange", away);
	return () => {
		clearTimeout(timer);
		document.removeEventListener("visibilitychange", away);
	};
}

export function ShownValue({
	held,
	label,
	read,
	part = "",
	start,
	link = false,
	prose = false,
}: {
	readonly held: HeldKeys | HeldItems;
	readonly label: string;
	/** Reads the value, each time it is asked for. */
	readonly read: (ctx: Context) => Promise<string>;
	/** Which one of a login's values it is. */
	readonly part?: string;
	/** Shows at first, for as long as if it was asked for. */
	readonly start?: string | undefined;
	/** A website's address: a link while it shows, if it is one. */
	readonly link?: boolean;
	/** A text rather than a code. */
	readonly prose?: boolean;
}) {
	const { t } = useMessages(messages);
	const showing = useAction(held);
	const copying = useAction(held);
	const [value, setValue] = useState(document.visibilityState === "hidden" ? undefined : start);
	const [copied, setCopied] = useState<"yes" | "no">();
	// Before the value is painted: from then on it always has something that hides it.
	useLayoutEffect(() => {
		if (value === undefined) return;
		return hidesSoon(() => setValue(undefined));
	}, [value]);
	useEffect(() => {
		if (copied !== "yes") return;
		const timer = setTimeout(() => setCopied(undefined), COPIED_MS);
		return () => clearTimeout(timer);
	}, [copied]);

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
	const words = {
		show: value === undefined ? t("show") : t("hide"),
		copy: copied === "yes" ? t("copied") : t("copy"),
	};
	const href = link && value !== undefined ? addressOf(value) : undefined;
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
							aria-label={`${words.show}: ${label}`}
							data-secrets-show={part}
							density="compact"
							hierarchy="tertiary"
							onClick={() => void show()}
							pending={showing.pending}
						>
							{words.show}
						</Button>
						<Button
							aria-label={`${words.copy}: ${label}`}
							data-secrets-copy={part}
							density="compact"
							hierarchy="tertiary"
							onClick={() => void copy()}
							pending={copying.pending}
						>
							{words.copy}
						</Button>
					</span>
				}
				label={label}
			/>
			<li className={styles.under}>
				{value === undefined ? null : (
					<>
						<pre className={prose ? `${styles.shown} ${styles.prose}` : styles.shown} data-secrets-shown={part}>
							{href === undefined ? (
								value
							) : (
								<a href={href} rel="noreferrer noopener" target="_blank">
									{value}
								</a>
							)}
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

/** `text` as an address to open: a web page's alone, never one that would run something. */
function addressOf(text: string): string | undefined {
	const whole = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/]*:\d/.test(text) ? text : `https://${text}`;
	if (!URL.canParse(whole)) return undefined;
	const { protocol, href } = new URL(whole);
	return protocol === "https:" || protocol === "http:" ? href : undefined;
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
