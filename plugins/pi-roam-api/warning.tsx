// A warning that stands on the page for as long as it is true.

import { Notice } from "@earendil-works/elanor-react";
import styles from "./api.module.css";

/** `title`, and `what` follows from it. */
export function Warning({ title, what }: { readonly title: string; readonly what: string }) {
	return (
		<div className={styles.warning}>
			<Notice.Root defaultOpen live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>{title}</Notice.Title>
				<Notice.Detail>{what}</Notice.Detail>
			</Notice.Root>
		</div>
	);
}
