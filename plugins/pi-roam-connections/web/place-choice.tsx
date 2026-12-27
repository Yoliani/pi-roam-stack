// Which place an account is shared with, among those where this person may do that.
import { PickRow, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import type { Place } from "./places.ts";
import styles from "./styles.module.css";

const keyOf = ({ thing, workspace }: Place) => `${workspace} ${thing ?? ""}`;

export function PlaceChoice({
	chosen,
	onChoose,
	places,
}: {
	readonly chosen: Place;
	readonly onChoose: (place: Place) => void;
	readonly places: readonly Place[];
}) {
	const { t } = useMessages(messages);
	return (
		<ul className={styles.place}>
			<PickRow
				label={t("place")}
				onPick={(key) => {
					const place = places.find((one) => keyOf(one) === key);
					if (place) onChoose(place);
				}}
				options={places.map((place) => ({ value: keyOf(place), label: place.name }))}
				presentation="dropdown"
				value={keyOf(chosen)}
			/>
		</ul>
	);
}
