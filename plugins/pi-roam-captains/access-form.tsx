// What a captain may do outside its own place, as a person chooses it: in the New captain form and in its settings. Only
// what they may give is offered, with why the rest is missing, and what it means is said before it is confirmed. One
// call gives it (`giveAccess`): the server sets the roles in it, as the person who calls.

import { Button } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type RolePlaceRow, ShareList, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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

/** One array for every render: another each time would tell the form of a change without end. */
const NO_PLACES: readonly WorkspaceId[] = [];
const NO_NAMES: readonly string[] = [];
const NO_ROWS: readonly RolePlaceRow[] = [];
const LIST = ["list"] as const;

const NOTHING: Chosen = { kind: "none", places: NO_PLACES };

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
export function useAccessChoice(given?: Chosen, isStopped: boolean | undefined = false) {
	const { list, root, places } = useGivable();
	const [picked, setPicked] = useState<Chosen | undefined>(given);
	const chosen: Chosen = isStopped
		? NOTHING
		: (picked ?? { kind: root === undefined ? "none" : "editor", places: NO_PLACES });
	const wish = useMemo((): AccessWish | null | undefined => {
		// What can't be read can't be given: a captain is made all the same.
		if (list.kind === "failed") return null;
		if (list.kind !== "ready" || isStopped === undefined) return undefined;
		if (chosen.kind === "none") return null;
		if (chosen.kind === "places")
			return chosen.places.length === 0 ? undefined : { role: "editor", places: [...chosen.places] };
		return root === undefined ? null : { role: chosen.kind, places: [root.workspace] };
	}, [list, root, isStopped, chosen.kind, chosen.places]);
	return { list, root, places, chosen, setPicked, wish };
}

/**
 * Who stands above a captain to be made in `workspace`, as the person who looks may see it: its Admins, whom nothing
 * shuts out, and those who are none and can change what comes down to it; `undefined` while it is read. The server
 * looks again, with all there is, as the access is given.
 */
function useAbove(
	workspace: WorkspaceId,
): { readonly admins: readonly string[]; readonly editors: readonly string[] } | undefined {
	const me = useMe();
	const places = useRolePlaces(PI_WORKSPACE, { containers: true });
	const rows = places.kind === "ready" ? places.rows : NO_ROWS;
	const path = useMemo(
		() =>
			rows
				.find((row) => row.workspace === workspace || (workspace === PI_WORKSPACE && row.path.length === 1))
				?.path.map((step) => step.workspace) ?? NO_PLACES,
		[rows, workspace],
	);
	// Cast: `""` is the place itself, as Pi's Share asks for it.
	const lists = useHeldEach(
		ShareList,
		path.map((each) => ({ workspace: each, thing: "" as ThingId })),
		LIST,
	);
	return useMemo(() => {
		if (places.kind === "loading" || lists.some(({ kind }) => kind === "loading")) return undefined;
		const all = lists.flatMap((hold) => (hold.kind === "ready" ? hold.held.data.list.rows : []));
		const others = all.filter(
			({ party }) => !(party.kind === "person" && me?.kind === "person" && party.person === me.person),
		);
		const admins = new Map(others.filter(({ role }) => role === "admin").map((row) => [row.partyKey, row.name]));
		const editors = new Map(
			others
				.filter(({ role, party, partyKey }) => role === "editor" && party.kind !== "agent" && !admins.has(partyKey))
				.map((row) => [row.partyKey, row.name]),
		);
		return { admins: [...admins.values()], editors: [...editors.values()] };
	}, [places.kind, lists, me]);
}

/** The Access rows of a form at `workspace`, and what the choice means. */
export function AccessChoice({
	choice: { list, root, places, chosen, setPicked },
	above,
	editors,
}: {
	readonly choice: ReturnType<typeof useAccessChoice>;
	/** Who could steer the captain from above. */
	readonly above: readonly string[];
	/** Who could change what comes down to it, and is no Admin: with any, nothing can be given. */
	readonly editors: readonly string[];
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	if (list.kind === "failed") return <ErrorLine text={list.error} />;
	if (list.kind !== "ready") return null;
	const isStopped = editors.length > 0;
	const options = [
		...(root === undefined || isStopped
			? []
			: [
					{ value: "editor" as const, label: t("accessEditor") },
					{ value: "admin" as const, label: t("accessAdmin") },
				]),
		...(places.length === 0 || isStopped ? [] : [{ value: "places" as const, label: t("accessPlaces") }]),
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
			{isStopped ? <RowNote>{t("accessEditors", editors.join(", "))}</RowNote> : null}
			{root !== undefined || isStopped ? null : (
				<RowNote>{t(places.length === 0 ? "accessOnlyNone" : "accessNoPi")}</RowNote>
			)}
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

/** The access choice in the form of a captain to be made in `workspace`; `undefined` names while they are read. */
export function useNewAccess(workspace: WorkspaceId) {
	const above = useAbove(workspace);
	const choice = useAccessChoice(undefined, above === undefined ? undefined : above.editors.length > 0);
	return { choice, admins: above?.admins ?? NO_NAMES, editors: above?.editors ?? NO_NAMES };
}

/**
 * Gives a captain just made what its person chose in the form, as they first see it with its chat. Until that is done it
 * says so, with why it was refused and one press to finish.
 */
export function ChosenAccess({ captain, crew, edit }: { captain: CaptainNow; crew: Owned; edit: Edit }) {
	const { t } = useMessages(messages);
	const { overlap, error, pending } = useAction(crew);
	const [wish, setWish] = useState<AccessNow["wish"]>(null);
	const { access, giveAccess } = edit;
	const isReady = captain.chat !== undefined;
	const finish = useCallback(
		(chosen: AccessWish) =>
			overlap((ctx) => giveAccess({ wish: chosen }, ctx)).then((reply) => {
				if (reply.kind === "done") setWish(null);
			}),
		[overlap, giveAccess],
	);
	const asked = useRef(false);
	useEffect(() => {
		if (!isReady || asked.current) return;
		asked.current = true;
		void overlap((ctx) => access({}, ctx)).then((reply) => {
			if (reply.kind !== "done" || reply.value.wish === null) return;
			setWish(reply.value.wish);
			if (reply.value.wish.isNew) void finish(reply.value.wish.access);
		});
	}, [isReady, overlap, access, finish]);
	if (wish === null || pending) return null;
	return (
		<div className={styles.notices} data-captain-access-unfinished="">
			<RowNote>{t("accessUnfinished")}</RowNote>
			<ErrorLine text={error} />
			<div className={styles.acts}>
				<Button density="compact" hierarchy="secondary" onClick={() => void finish(wish.access)}>
					{t("accessFinish")}
				</Button>
			</div>
		</div>
	);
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
	const { access, endAccess, giveAccess } = edit;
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
		() => (now === undefined ? [] : [...now.given, ...now.away, ...now.byHand].map(({ place }) => place)),
		[now],
	);
	const names = useTargetNames({ workspaces: places }).workspaces;
	const { list, root } = useGivable();
	if (now === undefined) return <ErrorLine text={error} />;
	const nameOf = (place: WorkspaceId) =>
		place === root?.workspace ? t("accessWholePi") : (names.get(place)?.name ?? t("accessSomewhere"));
	const roleName = (role: AccessNow["byHand"][number]["role"]) => t("roleName", role);
	const has = now.given.length + now.away.length > 0;
	const { wish } = now;
	const finish = () =>
		void overlap((ctx) => (wish === null ? undefined : giveAccess({ wish: wish.access }, ctx))).then((reply) => {
			// A refusal stays to be read.
			if (reply.kind === "done") void read();
		});
	const takeBack = () => void overlap((ctx) => endAccess({}, ctx)).then(() => read());
	return (
		<section data-captain-settings-part="access">
			<RowHeading>{t("access")}</RowHeading>
			<RowNote>{t("accessNote")}</RowNote>
			<RowList>
				{now.given.map(({ place, role }) => (
					<ValueRow key={place} label={nameOf(place)} value={roleName(role)} />
				))}
				{now.away.map(({ place, role }) => (
					<ValueRow description={t("accessAway")} key={place} label={nameOf(place)} value={roleName(role)} />
				))}
				{now.byHand.map(({ place, role }) => (
					<ValueRow description={t("accessShared")} key={place} label={nameOf(place)} value={roleName(role)} />
				))}
				{has || now.byHand.length > 0 ? null : <ValueRow label={t("accessNone")} value="" />}
			</RowList>
			{has || now.ended === "" ? null : <Ended why={now.ended} />}
			{has || now.others.length === 0 ? null : <RowNote>{t("accessOthers", now.others.join(", "))}</RowNote>}
			{has || now.editors.length === 0 ? null : <RowNote>{t("accessEditors", now.editors.join(", "))}</RowNote>}
			{wish === null || changing ? null : (
				<>
					<RowNote>{t("accessUnfinished")}</RowNote>
					<div className={styles.acts}>
						<Button disabled={pending} onClick={finish}>
							{t("accessFinish")}
						</Button>
					</div>
				</>
			)}
			{changing ? (
				<Change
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
	if (why.startsWith("above:")) return <RowNote>{t("accessEndedAbove", why.slice("above:".length).trim())}</RowNote>;
	const words = why === "chat" ? "accessEndedChat" : why === "open" ? "accessEndedOpen" : "accessEndedTaken";
	return <RowNote>{t(words)}</RowNote>;
}

type ChangeProps = {
	readonly captain: CaptainNow;
	readonly crew: Owned;
	readonly edit: Edit;
	readonly now: AccessNow;
	readonly onGiven: () => void;
	readonly onClose: () => void;
};

/** The choice in the settings, starting from what the captain has now, and the button that gives it. */
function Change({ captain, crew, edit, now, onGiven, onClose }: ChangeProps) {
	const { t } = useMessages(messages);
	const { root } = useGivable();
	const choice = useAccessChoice(chosenNow(now, root?.workspace), now.editors.length > 0);
	const { run, pending, error } = useAction(crew);
	const { wish } = choice;
	const none = wish === null;
	const hasChat = captain.chat !== undefined;
	const save = () =>
		void run(async (ctx) =>
			wish === undefined ? undefined : wish === null ? edit.endAccess({}, ctx) : edit.giveAccess({ wish }, ctx),
		).then((reply) => {
			onGiven();
			if (reply.kind === "done") onClose();
		});
	return (
		<>
			<AccessChoice above={now.above} choice={choice} editors={now.editors} />
			{!hasChat ? <RowNote>{t("accessNoChat")}</RowNote> : null}
			<div className={styles.acts}>
				<Button
					data-captain-access-give=""
					disabled={!none && (wish === undefined || !hasChat)}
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
