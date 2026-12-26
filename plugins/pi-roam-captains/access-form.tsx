// What a captain may do outside its own place, as a person chooses it: in the New captain form and in its settings. Only
// what they may give is offered, with why the rest is missing, and what it means is said before it is confirmed. The
// roles are set here, by the page, as the person who chose them; the server only allows it (`allowAccess`).

import { Button } from "@earendil-works/elanor-react";
import {
	type Context,
	PI_WORKSPACE,
	type SessionId,
	ShareList,
	type ThingId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type Access,
	CheckRow,
	ErrorLine,
	type Owned,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useHeldEach,
	useMe,
	useMessages,
	useNames,
	useRolePlaces,
	useTargetNames,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./captains.module.css";
import { type AccessNow, type AccessRole, type AccessWish, Captain, type CrewKind } from "./contract.ts";
import { messages } from "./messages.ts";
import type { CaptainNow } from "./on-page.ts";

type Edit = Access<typeof CrewKind.contract, "edit">;

/** What a person chose: Editor or Admin on the whole Pi, Editor at some places, or nothing outside its own. */
type Chosen = { readonly kind: "editor" | "admin" | "places" | "none"; readonly places: readonly WorkspaceId[] };

const NO_READ = [] as const;
/** One array for every render: another each time would tell the form of a change without end. */
const NO_PLACES: readonly WorkspaceId[] = [];
const LIST = ["list"] as const;

/** The places person who looks may give a role at: the whole Pi, `undefined` if not, and the others. */
function useGivable() {
	const list = useRolePlaces(PI_WORKSPACE, { containers: true });
	return useMemo(() => {
		if (list.kind !== "ready") return { list, root: undefined, places: [] };
		const mine = list.rows.filter(({ kind, role }) => role === "admin" && kind !== Captain.name);
		return {
			list,
			root: mine.find(({ path }) => path.length === 1),
			places: mine.filter(({ path }) => path.length > 1),
		};
	}, [list]);
}

/**
 * The choice of what a captain may do outside its place: `wish` is what was chosen, `null` for nothing, `undefined`
 * while it is read or no place is picked yet. Editor on the whole Pi unless the person can't give that; Admin is never
 * preselected.
 */
export function useAccessChoice(given?: Chosen) {
	const { list, root, places } = useGivable();
	const [picked, setPicked] = useState<Chosen | undefined>(given);
	const chosen: Chosen = picked ?? { kind: root === undefined ? "none" : "editor", places: NO_PLACES };
	const wish = useMemo((): AccessWish | null | undefined => {
		// What can't be read can't be given: a captain is made all the same.
		if (list.kind === "failed") return null;
		if (list.kind !== "ready") return undefined;
		if (chosen.kind === "none") return null;
		if (chosen.kind === "places")
			return chosen.places.length === 0 ? undefined : { role: "editor", places: [...chosen.places] };
		return root === undefined ? null : { role: chosen.kind, places: [root.workspace] };
	}, [list, root, chosen.kind, chosen.places]);
	return { list, root, places, chosen, setPicked, wish };
}

/** Who besides the person who looks is an Admin at `workspace`: whoever can't be shut out of a captain there. */
function useAdminsAbove(workspace: WorkspaceId): readonly string[] {
	const me = useMe();
	// Cast: `""` is the place itself, as Pi's Share asks for it.
	const hold = useHeld(ShareList, { workspace, thing: "" as ThingId }, LIST);
	if (hold.kind !== "ready") return [];
	return hold.held.data.list.rows
		.filter(
			({ role, party }) =>
				role === "admin" && !(party.kind === "person" && me?.kind === "person" && party.person === me.person),
		)
		.map(({ name }) => name);
}

/** The Access rows of a form at `workspace`, and what the choice means. */
export function AccessChoice({
	choice: { list, root, places, chosen, setPicked },
	above,
}: {
	readonly choice: ReturnType<typeof useAccessChoice>;
	/** Who could steer the captain from above. */
	readonly above: readonly string[];
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	if (list.kind === "failed") return <ErrorLine text={list.error} />;
	if (list.kind !== "ready") return null;
	const options = [
		...(root === undefined
			? []
			: [
					{ value: "editor" as const, label: t("accessEditor") },
					{ value: "admin" as const, label: t("accessAdmin") },
				]),
		...(places.length === 0 ? [] : [{ value: "places" as const, label: t("accessPlaces") }]),
		{ value: "none" as const, label: t("accessNone") },
	];
	const toggle = (place: WorkspaceId, on: boolean) =>
		setPicked({
			kind: "places",
			places: on ? [...chosen.places, place] : chosen.places.filter((each) => each !== place),
		});
	return (
		<div className={styles.access} data-captain-access={chosen.kind}>
			<RowNote>{t("accessHint")}</RowNote>
			<RowList>
				<PickRow
					label={t("accessRow")}
					onPick={(kind) => setPicked({ kind, places: chosen.places })}
					options={options}
					value={chosen.kind}
				/>
				{chosen.kind !== "places"
					? null
					: places.map((row) => (
							<CheckRow
								checked={chosen.places.includes(row.workspace)}
								key={row.workspace}
								label={names.place(row.kind, row.name)}
								onChange={(on: boolean) => toggle(row.workspace, on)}
							/>
						))}
			</RowList>
			{root !== undefined ? null : <RowNote>{t(places.length === 0 ? "accessOnlyNone" : "accessNoPi")}</RowNote>}
			{chosen.kind === "none" ? null : (
				<>
					<RowNote>{t(chosen.kind === "admin" ? "accessAdminRisk" : "accessEditorRisk")}</RowNote>
					<RowNote>{t("accessPrivate")}</RowNote>
					{above.length === 0 ? null : <RowNote>{t("accessAbove", above.join(", "))}</RowNote>}
				</>
			)}
		</div>
	);
}

/** `AccessChoice` in the form of a captain to be made in `workspace`. */
export function NewAccess({
	choice,
	workspace,
}: {
	readonly choice: ReturnType<typeof useAccessChoice>;
	readonly workspace: WorkspaceId;
}) {
	return <AccessChoice above={useAdminsAbove(workspace)} choice={choice} />;
}

/**
 * Gives session `session`'s agents what `wish` says, as the person on this page: `give` once the places are held, else
 * `undefined`.
 */
function useGive(edit: Edit | undefined, session: SessionId | undefined, wish: AccessWish | null | undefined) {
	const { t } = useMessages(messages);
	const holds = useHeldEach(
		Workspace,
		(wish?.places ?? []).map((workspace) => ({ workspace })),
		NO_READ,
	);
	if (edit === undefined || session === undefined || !wish || holds.some(({ kind }) => kind === "loading"))
		return undefined;
	return async (ctx: Context) => {
		const shares = holds.map((hold) => (hold.kind === "ready" ? hold.held.can.share : undefined));
		if (shares.includes(undefined)) throw new Error(t("accessNotYours"));
		await edit.allowAccess({ wish }, ctx);
		for (const share of shares) await share?.setRole({ party: { kind: "agent", session }, role: wish.role }, ctx);
	};
}

/** Gives a captain just made what its person chose in the form, as they first see it with its chat; draws a refusal. */
export function ChosenAccess({ captain, crew, edit }: { captain: CaptainNow; crew: Owned; edit: Edit }) {
	const { overlap, error } = useAction(crew);
	const [wish, setWish] = useState<AccessWish | null>(null);
	const { wished } = edit;
	const session = captain.chat === undefined ? undefined : (captain.session ?? undefined);
	const ready = session !== undefined;
	useEffect(() => {
		if (ready)
			void overlap((ctx) => wished({}, ctx)).then((reply) => {
				if (reply.kind === "done" && reply.value.wish !== null) setWish(reply.value.wish);
			});
	}, [ready, overlap, wished]);
	const give = useGive(edit, session, wish);
	const given = useRef<AccessWish>(undefined);
	useEffect(() => {
		if (give === undefined || wish === null || given.current === wish) return;
		given.current = wish;
		void overlap(give);
	}, [give, wish, overlap]);
	return <ErrorLine text={error} />;
}

/**
 * What the captain may do outside its place, in its settings: what was given here, with the way to change it and take it
 * back; what someone gave it under Share, which is only shown; and why the last one ended.
 */
export function AccessPart({ captain, crew, edit }: { captain: CaptainNow; crew: Owned; edit: Edit }) {
	const { t } = useMessages(messages);
	const { overlap, error, pending } = useAction(crew);
	const [now, setNow] = useState<AccessNow>();
	const [changing, setChanging] = useState(false);
	const { access, endAccess } = edit;
	const read = useCallback(
		() =>
			overlap((ctx) => access({}, ctx)).then((reply) => {
				if (reply.kind === "done") setNow(reply.value);
			}),
		[overlap, access],
	);
	const { session } = captain;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another chat has other roles.
	useEffect(() => void read(), [read, session]);
	const places = useMemo(
		() => (now === undefined ? [] : [...now.given, ...now.waiting, ...now.byHand].map(({ place }) => place)),
		[now],
	);
	const names = useTargetNames({ workspaces: places }).workspaces;
	const { list, root } = useGivable();
	if (now === undefined) return <ErrorLine text={error} />;
	const nameOf = (place: WorkspaceId) =>
		place === root?.workspace ? t("accessWholePi") : (names.get(place)?.name ?? t("accessSomewhere"));
	const roleName = (role: AccessNow["byHand"][number]["role"]) => t("roleName", role);
	const has = now.given.length + now.waiting.length > 0;
	const takeBack = () => void overlap((ctx) => endAccess({}, ctx)).then(() => read());
	return (
		<section data-captain-settings-part="access">
			<RowHeading>{t("access")}</RowHeading>
			<RowNote>{t("accessNote")}</RowNote>
			<RowList>
				{now.given.map(({ place, role }) => (
					<ValueRow key={place} label={nameOf(place)} value={roleName(role)} />
				))}
				{now.waiting.map(({ place, role }) => (
					<ValueRow description={t("accessWaiting")} key={place} label={nameOf(place)} value={roleName(role)} />
				))}
				{now.byHand.map(({ place, role }) => (
					<ValueRow description={t("accessShared")} key={place} label={nameOf(place)} value={roleName(role)} />
				))}
				{has || now.byHand.length > 0 ? null : <ValueRow label={t("accessNone")} value="" />}
			</RowList>
			{has || now.ended === "" ? null : <Ended why={now.ended} />}
			{has || now.others.length === 0 ? null : <RowNote>{t("accessOthers", now.others.join(", "))}</RowNote>}
			{changing ? (
				<Change
					above={now.above}
					captain={captain}
					crew={crew}
					edit={edit}
					now={now}
					onClose={() => setChanging(false)}
					onGiven={() => void read()}
				/>
			) : (
				<div className={styles.acts}>
					<Button disabled={list.kind === "loading"} onClick={() => setChanging(true)}>
						{t(has ? "accessChange" : "accessGive")}
					</Button>
					{has ? (
						<Button disabled={pending} hierarchy="tertiary" onClick={takeBack}>
							{t("accessTakeBack")}
						</Button>
					) : null}
				</div>
			)}
			<ErrorLine text={error} />
		</section>
	);
}

/** Why access ended, in words. */
function Ended({ why }: { readonly why: string }) {
	const { t } = useMessages(messages);
	if (why.startsWith("others:"))
		return <RowNote>{t("accessEndedOthers", why.slice("others:".length).trim())}</RowNote>;
	const words = why === "chat" ? "accessEndedChat" : why === "open" ? "accessEndedOpen" : "accessEndedTaken";
	return <RowNote>{t(words)}</RowNote>;
}

type ChangeProps = {
	readonly captain: CaptainNow;
	readonly crew: Owned;
	readonly edit: Edit;
	readonly now: AccessNow;
	readonly above: readonly string[];
	readonly onGiven: () => void;
	readonly onClose: () => void;
};

/** The choice in the settings, starting from what the captain has now, and the button that gives it. */
function Change({ captain, crew, edit, now, above, onGiven, onClose }: ChangeProps) {
	const { t } = useMessages(messages);
	const { root } = useGivable();
	const choice = useAccessChoice(chosenNow(now, root?.workspace));
	const { run, pending, error } = useAction(crew);
	const session = captain.chat === undefined ? undefined : (captain.session ?? undefined);
	const give = useGive(edit, session, choice.wish);
	const none = choice.wish === null;
	const save = () =>
		void run(async (ctx) => (none ? edit.endAccess({}, ctx) : give?.(ctx))).then((reply) => {
			onGiven();
			if (reply.kind === "done") onClose();
		});
	return (
		<>
			<AccessChoice above={above} choice={choice} />
			{session === undefined ? <RowNote>{t("accessNoChat")}</RowNote> : null}
			<div className={styles.acts}>
				<Button
					data-captain-access-give=""
					disabled={!none && give === undefined}
					hierarchy="primary"
					onClick={save}
					pending={pending}
				>
					{t(none ? "accessSaveNone" : "accessGiveNow")}
				</Button>
				<Button disabled={pending} hierarchy="tertiary" onClick={onClose}>
					{t("accessCancel")}
				</Button>
			</div>
			<ErrorLine text={error} />
		</>
	);
}

/** What was given, as the choice shows it; `undefined` for the usual start. */
function chosenNow({ given }: AccessNow, root: WorkspaceId | undefined): Chosen | undefined {
	const [first] = given;
	if (first === undefined) return undefined;
	// Cast: only these two are given here.
	if (first.place === root) return { kind: first.role as AccessRole, places: [] };
	return { kind: "places", places: given.map(({ place }) => place) };
}
