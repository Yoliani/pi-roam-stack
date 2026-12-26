// How a part says good, warn, bad or info, everywhere the same: a small dot in that colour beside words that say it too.

import styles from "./genui.module.css";
import type { Tone } from "./spec.ts";

export const Dot = ({ tone }: { readonly tone: Tone }) => (
	<i aria-hidden="true" className={styles.dot} data-tone={tone} />
);
