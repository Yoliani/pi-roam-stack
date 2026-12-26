// The places a key can be kept to, by name: every one that holds sessions, but the whole Pi. And the choice between
// everywhere and some of them.

import { SegmentedControl, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CheckRow, ErrorLine, RowList, SearchField, useMessages, useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { messages } from "./messages.ts";
import type { Scope } from "./own.ts";
import { PLACES_MAX } from "./rules.ts";
import styles from "./secrets.module.css";

export type Place = { readonly workspace: WorkspaceId; readonly name: string; readonly above: string };

/** From how many places on the list has a search. */
const SEARCHED = 8;

/** The places, by name; `undefined` until they are known. `above`: the places it is in. */
export function usePlaces(): { readonly places: readonly Place[] | undefined; readonly error: string | undefined } {
	const hold = useRolePlaces(PI_WORKSPACE, { containers: true });
	const rows = hold.kind === "ready" ? hold.rows : undefined;
	const places = useMemo(
		() =>
			rows
				// A path starts at Pi and ends with the place itself. Pi is no choice here: a key for it is one for everywhere.
				?.filter(({ path }) => path.length > 1)
				.map(({ workspace, name, path }) => ({
					workspace,
					name,
					above: path
						.slice(1, -1)
						.map((each) => each.name)
						.join(" › "),
				}))
				.toSorted((a, b) => a.name.localeCompare(b.name)),
		[rows],
	);
	return { places, error: hold.kind === "failed" ? hold.error : undefined };
}

/** `scope` in a few words. */
export function useScopeWords(places: readonly Place[] | undefined): (scope: Scope) => string {
	const { t } = useMessages(messages);
	return (scope) => {
		if (scope.kind === "everywhere") return t("everywhere");
		if (places === undefined) return "";
		const [first, ...more] = places.filter(({ workspace }) => scope.places.includes(workspace));
		if (first === undefined) return t("noPlaceLeft");
		if (more.length > 0) return t("placesCount", more.length + 1);
		// Two may have one name: then with those it is in.
		const alone = places.filter(({ name }) => name === first.name).length === 1;
		return alone || first.above === "" ? first.name : `${first.above} › ${first.name}`;
	};
}

/**
 * Chooses where a key may be used. `onChange` gets every choice that stands by itself; "Only in…" with no project yet
 * is `undefined`: nothing to save.
 */
export function WhereField({
	scope,
	onChange,
}: {
	readonly scope: Scope;
	readonly onChange: (scope: Scope | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const { places, error } = usePlaces();
	const [only, setOnly] = useState(scope.kind === "places");
	const [asked, setAsked] = useState("");
	const chosen = scope.kind === "places" ? scope.places : [];
	const wanted = asked.trim().toLowerCase();
	const found = places?.filter(({ name, above }) => `${above} ${name}`.toLowerCase().includes(wanted));
	const choose = (kind: Scope["kind"]) => {
		setOnly(kind === "places");
		if (kind === "everywhere") onChange({ kind });
		else onChange(chosen.length > 0 ? { kind, places: [...chosen] } : undefined);
	};
	const check = (workspace: WorkspaceId, on: boolean) => {
		// What is gone leaves with the next change.
		const live = chosen.filter((each) => places?.some((place) => place.workspace === each));
		const next = on ? [...live, workspace] : live.filter((each) => each !== workspace);
		onChange(next.length > 0 ? { kind: "places", places: next } : undefined);
	};
	return (
		<div className={styles.where} data-secrets-where="">
			<SegmentedControl.Root<Scope["kind"]>
				aria-label={t("where")}
				className={styles.choice}
				onValueChange={([kind]) => {
					if (kind !== undefined) choose(kind);
				}}
				value={[only ? "places" : "everywhere"]}
			>
				<SegmentedControl.Item value="everywhere">{t("everywhere")}</SegmentedControl.Item>
				<SegmentedControl.Item value="places">{t("onlyIn")}</SegmentedControl.Item>
			</SegmentedControl.Root>
			{!only || places === undefined ? null : places.length === 0 ? (
				<Text className={styles.muted}>{t("noPlaces")}</Text>
			) : (
				<>
					{places.length < SEARCHED ? null : (
						<SearchField
							autoFocus={false}
							clearLabel={t("clearFind")}
							onChange={setAsked}
							placeholder={t("findPlace")}
							value={asked}
						/>
					)}
					<section aria-label={t("places")} className={styles.places}>
						<RowList>
							{found?.map(({ workspace, name, above }) => {
								const on = chosen.includes(workspace);
								return (
									<CheckRow
										checked={on}
										data={{ "data-secrets-place": name }}
										description={above === "" ? undefined : above}
										disabled={!on && chosen.length >= PLACES_MAX}
										key={workspace}
										label={name}
										onChange={(next) => check(workspace, next)}
									/>
								);
							})}
						</RowList>
					</section>
					{chosen.length > 0 ? null : <Text className={styles.muted}>{t("choosePlace")}</Text>}
				</>
			)}
			<ErrorLine text={error} />
		</div>
	);
}
