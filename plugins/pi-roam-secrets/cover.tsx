// Covers a form with values in it once nobody typed or pressed in it for 30 seconds, or its tab went out of sight. What
// was typed is kept in the page's memory, and its fields are gone until the person goes on.

import { Button, Text } from "@earendil-works/elanor-react";
import { useMessages, VisibilityIcon } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./secrets.module.css";
import { SHOWN_MS } from "./shown-value.tsx";

export function Cover({ children }: { readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	// Its fields may come once nobody looks any more.
	const [covered, setCovered] = useState(() => document.visibilityState === "hidden");
	const again = useRef(() => {});
	useEffect(() => {
		if (covered) return;
		const cover = () => setCovered(true);
		const away = () => {
			if (document.visibilityState === "hidden") cover();
		};
		let timer = setTimeout(cover, SHOWN_MS);
		again.current = () => {
			clearTimeout(timer);
			timer = setTimeout(cover, SHOWN_MS);
		};
		document.addEventListener("visibilitychange", away);
		return () => {
			clearTimeout(timer);
			again.current = () => {};
			document.removeEventListener("visibilitychange", away);
		};
	}, [covered]);
	if (covered)
		return (
			<div className={styles.covered} data-secrets-covered="">
				<Text>{t("covered")}</Text>
				<Button autoFocus iconStart={<VisibilityIcon />} onClick={() => setCovered(false)}>
					{t("goOn")}
				</Button>
			</div>
		);
	return (
		<div
			className={styles.uncovered}
			onKeyDownCapture={() => again.current()}
			onPasteCapture={() => again.current()}
			onPointerDownCapture={() => again.current()}
		>
			{children}
		</div>
	);
}
