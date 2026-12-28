// The places a key can be kept to, by name: every one that holds sessions, but the whole Pi. And the choice between
// everywhere and some of them.

import { SegmentedControl, Text } from "@earendil-works/elanor-react";
import { type Context, PI_WORKSPACE, RolePlaces, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	RowList,
	SearchField,
	useAction,
	useHeld,
	useMessages,
	useRolePlaces,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { messages } from "./messages.ts";
import type { Saved, Scope } from "./own.ts";
import { PLACES_MAX } from "./rules.ts";
import styles from "./secrets.module.css";

export type Place = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	/** The places it is in. */
	readonly above: string;
	/** When it was made, for one that shares its name and the place it is in with another; else empty. */
	readonly twin: string;
	/** Its name as it can be told from every other. */
	readonly label: string;
};

/** From how many places on the list has a search. */
const SEARCHED = 8;

const LIST = ["list"] as const;

/** The places, by name, live; `undefined` until they are known. */
export function usePlaces(): { readonly places: readonly Place[] | undefined; readonly error: string | undefined } {
	const { t } = useMessages(messages);
	const hold = useRolePlaces(PI_WORKSPACE, { containers: true });
	const rows = hold.kind === "ready" ? hold.rows : undefined;
	const named = useMemo(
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
				})),
		[rows],
	);
	const alike = useMemo(() => {
		const all = new Map<string, WorkspaceId[]>();
		for (const { workspace, name, above } of named ?? []) {
			const key = JSON.stringify([above, name]);
			all.set(key, [...(all.get(key) ?? []), workspace]);
		}
		return new Map(
			[...all.values()].filter((each) => each.length > 1).flatMap((each) => each.map((id) => [id, each])),
		);
	}, [named]);
	// When each was made, only where two can't be told apart without it.
	const asked = { under: PI_WORKSPACE, kind: "", containers: true, makes: "", activity: true } as const;
	const made = useHeld(RolePlaces, alike.size === 0 ? undefined : asked, LIST);
	const times = made.kind === "ready" ? made.held.data.list.rows : undefined;
	const places = useMemo(() => {
		if (named === undefined || (alike.size > 0 && times === undefined)) return undefined;
		const madeAt = new Map(
			(times ?? []).map(({ workspace, activity }) => [workspace, activity?.madeAt ?? 0] as const),
		);
		return named
			.map((place): Place => {
				const { workspace, name, above } = place;
				const whole = above === "" ? name : `${above} › ${name}`;
				const twins = alike.get(workspace);
				if (twins === undefined) return { ...place, twin: "", label: whole };
				const order = twins.toSorted((a, b) => (madeAt.get(a) ?? 0) - (madeAt.get(b) ?? 0) || (a < b ? -1 : 1));
				const twin = t("placeMade", madeAt.get(workspace) ?? 0, order.indexOf(workspace) + 1);
				return { ...place, twin, label: `${whole} (${twin})` };
			})
			.toSorted((a, b) => a.name.localeCompare(b.name));
	}, [named, alike, times, t]);
	const failed = hold.kind === "failed" ? hold : made.kind === "failed" ? made : undefined;
	return { places, error: failed?.error };
}

/** The name of `workspace` among `places`; of one that isn't there, that it is gone; while none are known, its id. */
export function usePlaceLabel(places: readonly Place[] | undefined): (workspace: WorkspaceId) => string {
	const { t } = useMessages(messages);
	return (workspace) => {
		if (places === undefined) return `${t("placeUnnamed")} (${workspace})`;
		return places.find((place) => place.workspace === workspace)?.label ?? t("placeGone");
	};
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
		return places.filter(({ name }) => name === first.name).length === 1 ? first.name : first.label;
	};
}

/** What the button of a form that saves a key says: where the key will be used. */
export function useSaveWords(places: readonly Place[] | undefined): (scope: Scope | undefined) => string {
	const { t } = useMessages(messages);
	const label = usePlaceLabel(places);
	return (scope) => {
		if (scope === undefined) return t("save");
		if (scope.kind === "everywhere") return t("saveAll");
		const [first, ...more] = scope.places;
		return more.length > 0 ? t("saveFor", t("placesCount", more.length + 1)) : t("saveFor", label(first!));
	};
}

/**
 * Chooses where a key may be used. `scope` `undefined`: nothing is chosen yet. `onChange` gets every choice that stands
 * by itself; "Only in…" with no project yet is `undefined`: nothing to save.
 */
export function WhereField({
	scope,
	mayWiden = true,
	onChange,
}: {
	readonly scope: Scope | undefined;
	/** Whether a choice may give more than `scope` does. One that only takes back can always be made. */
	readonly mayWiden?: boolean;
	readonly onChange: (scope: Scope | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const { places, error } = usePlaces();
	/** "Only in…" was pressed and no project is ticked yet: until then what `scope` says holds. */
	const [open, setOpen] = useState(false);
	const within = scope?.kind === "places";
	useEffect(() => {
		if (within) setOpen(false);
	}, [within]);
	const kind = open ? "places" : scope?.kind;
	const only = kind === "places";
	const [asked, setAsked] = useState("");
	const chosen = scope?.kind === "places" ? scope.places : [];
	const isListed = (workspace: WorkspaceId) => places?.some((place) => place.workspace === workspace) === true;
	const wanted = asked.trim().toLowerCase();
	// One that is archived or gone, or all of them if none can be listed: allowed still, and to be taken back.
	const unlisted = places === undefined && error === undefined ? [] : chosen.filter((each) => !isListed(each));
	const found = places?.filter(({ name, above }) => `${above} ${name}`.toLowerCase().includes(wanted));
	const choose = (kind: Scope["kind"]) => {
		setOpen(kind === "places" && !within);
		if (kind === "everywhere") onChange({ kind });
		else onChange(chosen.length > 0 ? { kind, places: [...chosen] } : undefined);
	};
	const check = (workspace: WorkspaceId, on: boolean) => {
		const next = on ? [...chosen, workspace] : chosen.filter((each) => each !== workspace);
		// In a form the last one unticked leaves "Only in…" as it is.
		if (next.length === 0) setOpen(true);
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
				value={kind === undefined ? [] : [kind]}
			>
				<SegmentedControl.Item disabled={!mayWiden && scope?.kind !== "everywhere"} value="everywhere">
					{t("everywhere")}
				</SegmentedControl.Item>
				<SegmentedControl.Item value="places">{t("onlyIn")}</SegmentedControl.Item>
			</SegmentedControl.Root>
			{kind === undefined ? <Text className={styles.muted}>{t("chooseWhere")}</Text> : null}
			{!only || (places === undefined && unlisted.length === 0) ? null : places?.length === 0 &&
				unlisted.length === 0 ? (
				<Text className={styles.muted}>{t("noPlaces")}</Text>
			) : (
				<>
					{places === undefined || places.length < SEARCHED ? null : (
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
							{found?.map(({ workspace, name, above, twin }) => {
								const on = chosen.includes(workspace);
								return (
									<CheckRow
										checked={on}
										data={{ "data-secrets-place": name }}
										description={[above, twin].filter((each) => each !== "").join(" · ") || undefined}
										disabled={
											!on && ((!mayWiden && scope?.kind !== "everywhere") || chosen.length >= PLACES_MAX)
										}
										key={workspace}
										label={name}
										onChange={(next) => check(workspace, next)}
									/>
								);
							})}
							{unlisted.map((workspace) => (
								<CheckRow
									checked
									data={{ "data-secrets-place-unlisted": workspace }}
									key={workspace}
									label={`${t(places === undefined ? "placeUnnamed" : "placeGone")} (${workspace})`}
									onChange={() => check(workspace, false)}
								/>
							))}
						</RowList>
					</section>
					{chosen.length > 0 ? null : <Text className={styles.muted}>{t("choosePlace")}</Text>}
				</>
			)}
			{open && scope?.kind === "everywhere" ? <output>{t("stillEverywhere")}</output> : null}
			<ErrorLine text={error} />
		</div>
	);
}

/** Where what is called `name` may be used, on its page: each choice is saved as it is made. */
export function Where({
	label,
	name,
	scope,
	mayWiden,
	onSave,
}: {
	readonly label: string;
	readonly name: string;
	readonly scope: Scope;
	/** Whether more places can be allowed: all that touches is on the page. */
	readonly mayWiden: boolean;
	/** Saves `scope`; `after`: the count this page's own change just before came to. */
	readonly onSave: (scope: Scope, after: number | undefined, ctx: Context) => Promise<Saved>;
}) {
	const { t } = useMessages(messages);
	const where = useAction();
	/** The last project was unticked; the choice is taken by another; or this was changed elsewhere, and nothing done. */
	const [said, setSaid] = useState<"last" | "taken" | "changed">();
	/** What the choices come to that are still being saved. */
	const [going, setGoing] = useState<Scope>();
	const next = useRef<Scope>(undefined);
	const shown = going ?? scope;
	const save = async (to: Scope) => {
		next.current = to;
		setGoing(to);
		// The one under way takes it along: a second one unticked goes on from the first, and never brings it back.
		if (going !== undefined) return;
		let after: number | undefined;
		while (next.current !== undefined) {
			const now = next.current;
			next.current = undefined;
			const saved = await where.overlap((ctx) => onSave(now, after, ctx));
			if (saved.kind !== "done" || saved.value.kind !== "saved") {
				if (saved.kind === "done" && saved.value.kind !== "saved") setSaid(saved.value.kind);
				break;
			}
			after = saved.value.rev;
		}
		next.current = undefined;
		setGoing(undefined);
	};
	return (
		<div className={styles.where}>
			<h3 className={styles.label}>{label}</h3>
			<WhereField
				// While one is being saved, others can only take back.
				mayWiden={mayWiden && going === undefined}
				onChange={(to) => {
					setSaid(to === undefined && shown.kind === "places" ? "last" : undefined);
					if (to !== undefined) void save(to);
				}}
				scope={shown}
			/>
			{said === "last" ? <output className={styles.muted}>{t("choosePlace")}</output> : null}
			<ErrorLine text={said === "taken" ? t("taken", name) : said === "changed" ? t("keyChanged") : where.error} />
		</div>
	);
}

/** Whether the places can be named: before that nothing that touches them is widened. */
export function usePlacesKnown(): boolean {
	return usePlaces().places !== undefined;
}

/** How long a page waits for all of itself before it shows what there is, in ms. */
const SLOW_MS = 1_000;

/** Whether what is loading takes long: then a page shows what can be taken back without it. */
export function useSlow(loading: boolean): boolean {
	const [slow, setSlow] = useState(false);
	useEffect(() => {
		if (!loading) return setSlow(false);
		const timer = setTimeout(() => setSlow(true), SLOW_MS);
		return () => clearTimeout(timer);
	}, [loading]);
	return slow;
}
