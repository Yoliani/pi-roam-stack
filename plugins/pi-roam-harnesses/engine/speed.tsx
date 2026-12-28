// How fast a harness's model answers, beside Pi's pickers of its model and its effort: only where it has more than one
// speed. The normal one at first; what the harness says of another stands under its name.

import { Dropdown } from "@earendil-works/elanor-react";
import { BoltIcon, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { HarnessId } from "../harnesses.ts";
import { messages } from "../messages.ts";
import styles from "./page.module.css";

/** A speed to choose; `id` `""`: the normal one. */
export type SpeedChoice = {
	readonly id: string;
	readonly name: string;
	readonly about: string;
	readonly times: number;
};

const NORMAL = "normal";

export function SpeedPicker({
	harness,
	speeds,
	value,
	onPick,
}: {
	readonly harness: HarnessId;
	/** Those beside the normal one. */
	readonly speeds: readonly SpeedChoice[];
	readonly value: string;
	readonly onPick: (speed: string) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	if (speeds.length === 0) return null;
	const nameOf = (id: string) => t("speedIs", id, speeds.find((one) => one.id === id)?.name ?? id);
	const costs = ({ about, times }: SpeedChoice) =>
		about || (times > 1 ? t("speedTimes", times) : harness === "claude-code" ? t("speedClaude") : "");
	return (
		<Dropdown.Root
			onOpenChange={popup.onOpenChange}
			onValueChange={(next: string | null) => {
				const speed = next === NORMAL ? "" : next;
				if (speed !== null && speed !== value) onPick(speed);
			}}
			open={popup.open}
			value={value || NORMAL}
		>
			<Dropdown.Trigger
				aria-label={t("speed")}
				className={styles.speed}
				data-harness-speed={value || NORMAL}
				density="compact"
				variant="ghost"
			>
				<span className={styles.speedNow}>
					{value === "" ? null : <BoltIcon />}
					<span>{nameOf(value)}</span>
				</span>
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup data-harness-speeds="">
						<Dropdown.List>
							<Dropdown.Item data-harness-pick-speed={NORMAL} value={NORMAL}>
								<Dropdown.ItemText>{nameOf("")}</Dropdown.ItemText>
								<Dropdown.ItemIndicator />
							</Dropdown.Item>
							{speeds.map((one) => (
								<Dropdown.Item data-harness-pick-speed={one.id} key={one.id} value={one.id}>
									<Dropdown.ItemText>
										<span className={styles.speedName}>{nameOf(one.id)}</span>
										{costs(one) === "" ? null : <span className={styles.speedAbout}>{costs(one)}</span>}
									</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
