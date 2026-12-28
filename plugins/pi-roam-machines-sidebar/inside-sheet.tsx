// Where a project stands in the person's list. Shown inside another by their own choice, it is chosen here and nothing in Pi
// changes; a sub-project in Pi itself is said to be one, and where it is moved.

import { Text } from "@earendil-works/elanor-react";
import { ErrorLine, PickRow, RowList, SheetFrame, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { showInside } from "./inside-store.ts";
import { idsOf, useKnown } from "./known.ts";
import { messages } from "./messages.ts";
import { fullName, placesFor } from "./nesting.ts";
import { web } from "./open.ts";
import styles from "./project-sheet.module.css";

export const ProjectInside = web.modalRoute("project-inside");
export const openInside = (id: string) => openModalRoute(ProjectInside, [id]);

const TOP = "";

export function InsideSheet({ route, close }: ModalRouteProps<string>) {
	const { t } = useMessages(messages);
	const { nest, machines } = useKnown();
	const [error, setError] = useState<string>();
	const key = nest.keyOf.get(route.value);
	const parent = nest.parentOf.get(key ?? "");
	const pick = async (to: string) => setError(await showInside(idsOf(route.value), to === TOP ? [] : idsOf(to)));
	const on = parent?.machine == null ? undefined : (machines.get(parent.machine)?.name ?? t("anotherMachine"));
	return (
		<SheetFrame onClose={close} title={nest.nameOf.get(key ?? "") ?? t("project")}>
			{key === undefined ? (
				<Text>{t("notFound")}</Text>
			) : parent !== undefined && parent.machine !== undefined ? (
				<div className={styles.sheet}>
					<Text>{t("isReal", fullName(nest, parent.key), on)}</Text>
					<Text className={styles.quiet}>{t("moveReal")}</Text>
				</div>
			) : (
				<div className={styles.sheet}>
					<Text className={styles.quiet}>{t("insideHint")}</Text>
					<RowList>
						<PickRow
							data={{ "data-project-inside": "" }}
							label={t("shownInside")}
							onPick={(to) => void pick(to)}
							options={[
								{ value: TOP, label: t("onItsOwn") },
								...placesFor(nest, key).map((each) => ({ value: each, label: fullName(nest, each) })),
							]}
							value={parent?.key ?? TOP}
						/>
					</RowList>
					<ErrorLine text={error} />
				</div>
			)}
		</SheetFrame>
	);
}
