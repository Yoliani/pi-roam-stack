// A member's face: its letter in its colour, which the outcome names it by too.

import { letterOf } from "./contract.ts";
import styles from "./council.module.css";

export function Face({ member }: { readonly member: number }) {
	return (
		<span aria-hidden="true" className={styles.face} data-member={member}>
			{letterOf(member)}
		</span>
	);
}
