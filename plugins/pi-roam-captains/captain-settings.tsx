// A captain's settings in a window over whatever the page shows: its name, line and face, the machine, folder and model
// its own chat works with, its crew's limit and defaults, what it may do outside its place, and its documents. The row menu's "Captain settings…" opens
// it, by the captain's id in the address, so Back closes it. As in every settings of Pi, a change is saved as it is
// made; what the reader may not change is shown as it is.

import { Button, Field, Input, Text } from "@earendil-works/elanor-react";
import {
	type Context,
	checkValue,
	idOf,
	NAME_MAX,
	type SessionId,
	type ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ConversationChoice, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ErrorLine,
	NotAvailable,
	type Owned,
	PickRow,
	type RouteShape,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	SmartToyIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useTargetNames,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { type ModalRouteProps, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker, useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";
import { AccessPart } from "./access-form.tsx";
import { BoardRow } from "./board-card.tsx";
import styles from "./captains.module.css";
import { ABOUT_MAX, Captain, CrewKind, LIMIT_MAX } from "./contract.ts";
import { FacePicker } from "./face-picker.tsx";
import { menuGone } from "./menu-gone.ts";
import { messages } from "./messages.ts";
import { type CaptainNow, useCaptain } from "./on-page.ts";
import { captainsPlugin } from "./plugin.ts";

/** The settings window's name in the address, before its captain's id. */
export const CaptainSettingsRoute = captainsPlugin.modalRoute("settings");

/** Which captain the window shows, from the address; `undefined` for none that can be one. */
export const captainRoute: RouteShape<WorkspaceId | undefined> = {
	parse: ([captain, ...rest]) => {
		if (captain === undefined) return { value: undefined, inner: [] };
		if (rest.length > 0 || checkValue(WorkspaceId, captain) !== undefined) return undefined;
		// Cast: checked just now.
		return { value: captain as WorkspaceId, inner: [] };
	},
	format: (captain) => (captain === undefined ? [] : [captain]),
};

/** The captain's row menu: its settings, right above those of its place. */
export const CAPTAIN_SETTINGS: RailAction = {
	id: captainsPlugin.id("settings"),
	title: messages.message("captainSettings"),
	order: 85,
	icon: SmartToyIcon,
	appliesTo: (row) => row.kind === "workspace" && row.presence.kind === "present",
	run: async (row) => {
		// Not waited for: the menu stays open as long as this runs.
		void menuGone().then(() => openModalRoute(CaptainSettingsRoute, [row.workspace]));
	},
};

export function CaptainSettings({ route, close }: ModalRouteProps<WorkspaceId | undefined>) {
	const { t } = useMessages(messages);
	const workspace = route.value;
	const place = useWorkspace(workspace, INFO);
	const info = place.kind === "ready" ? place.held.data.info : undefined;
	const isCaptain = info?.kind === Captain.name;
	return (
		<SheetFrame onClose={close} title={isCaptain ? t("settingsOf", info.name) : t("captain")}>
			{workspace !== undefined && isCaptain ? (
				<Settings key={workspace} workspace={workspace} />
			) : place.kind === "failed" ? (
				<ErrorLine text={place.error} />
			) : place.kind === "loading" && workspace !== undefined ? null : (
				<NotAvailable />
			)}
		</SheetFrame>
	);
}

const INFO = ["info"] as const;
const CREW = ["limit", "files", "decisions", "restAfter", "boardNow"] as const;
const NO_READ = [] as const;

type Place = { readonly workspace: WorkspaceId };

function Settings({ workspace }: Place) {
	const { t } = useMessages(messages);
	const captain = useCaptain(workspace);
	const place = useWorkspace(workspace, NO_READ);
	const things = useThings(workspace, { kind: CrewKind, from: "here" });
	const row = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, workspace, row === undefined ? undefined : idOf(CrewKind, row), CREW);
	const crew = hold.kind === "ready" ? hold.held : undefined;
	const edit = crew?.can.edit;
	const face = usePick(crew, captain?.chosen ?? "", async (picked: string, ctx) =>
		edit?.setFace({ face: picked }, ctx),
	);
	const limit = usePick(crew, crew?.data.limit ?? 1, async (next: number, ctx) =>
		edit?.setLimit({ limit: next }, ctx),
	);
	const board = usePick(crew, crew?.data.boardNow.cap ?? 0, async (cap: number, ctx) => edit?.setBoard({ cap }, ctx));
	if (things.kind === "failed" || hold.kind === "failed")
		return <ErrorLine text={things.kind === "failed" ? things.error : (hold as { error: string }).error} />;
	if (captain === undefined || crew === undefined || place.kind !== "ready") return null;
	const { rename } = place.held.can;
	return (
		<div className={styles.settings} data-captain-settings={workspace}>
			{edit === undefined ? <RowNote>{t("settingsReadOnly")}</RowNote> : null}
			<TextSetting
				hint={undefined}
				label={t("name")}
				max={NAME_MAX}
				of={place.held}
				onSave={rename === undefined ? undefined : (name, ctx) => rename.setName({ name }, ctx)}
				part="name"
				required
				value={captain.name}
			/>
			<TextSetting
				hint={t("lineHint")}
				label={t("line")}
				max={ABOUT_MAX}
				of={crew}
				onSave={edit === undefined ? undefined : (about, ctx) => edit.setAbout({ about }, ctx)}
				part="about"
				value={captain.about}
			/>
			{edit === undefined ? (
				<img alt="" className={styles.face} src={captain.face} />
			) : (
				<div>
					<FacePicker disabled={false} onPick={face.pick} value={face.shown} />
					<ErrorLine text={face.error} />
				</div>
			)}
			<section data-captain-settings-part="chat">
				<RowHeading>{t("itself")}</RowHeading>
				<ChatRows captain={captain} />
				<RestRow after={crew.data.restAfter} crew={crew} edit={edit} />
			</section>
			<section data-captain-settings-part="crew">
				<RowHeading>{t("crew")}</RowHeading>
				<RowNote>{t("crewDefaultsNote")}</RowNote>
				<RowList>
					<PickRow
						data={{ "data-captain-settings-limit": String(crew.data.limit) }}
						description={t("crewLimitHint")}
						label={t("crewLimit")}
						onPick={edit === undefined ? undefined : (next) => limit.pick(Number(next))}
						options={LIMITS}
						presentation="dropdown"
						value={String(limit.shown)}
					/>
					<CrewDefaults workspace={workspace} />
				</RowList>
				<ErrorLine text={limit.error} />
				<BoardRow
					cap={crew.data.boardNow.cap}
					error={board.error}
					onPick={edit === undefined ? undefined : board.pick}
					shown={board.shown}
				/>
			</section>
			{edit === undefined ? null : <AccessPart captain={captain} crew={crew} edit={edit} />}
			{edit === undefined ? null : <Followed crew={crew} edit={edit} />}
			<Documents files={{ ...crew.data.files, decisions: crew.data.decisions }} workspace={workspace} />
		</div>
	);
}

/** The times a person can choose from, in hours. */
const REST_HOURS = [1, 2, 4, 8, 24];
const HOUR = 3_600_000;

/** Whether its context starts fresh once it is quiet, and after how long. */
function RestRow({
	crew,
	after: now,
	edit,
}: {
	readonly crew: Owned;
	readonly after: number;
	readonly edit: Edit | undefined;
}) {
	const { t } = useMessages(messages);
	const after = usePick(crew, now, async (next: number, ctx) => edit?.setRest({ after: next }, ctx));
	const times = [...new Set([...REST_HOURS.map((hours) => hours * HOUR), ...(after.shown > 0 ? [after.shown] : [])])];
	return (
		<>
			<RowList>
				<PickRow
					data={{ "data-captain-settings-rest": String(now) }}
					description={t("restHint")}
					label={t("rest")}
					onPick={edit === undefined ? undefined : (next) => after.pick(Number(next))}
					options={[
						{ value: "0", label: t("restNever") },
						...times.sort((a, b) => a - b).map((ms) => ({ value: String(ms), label: t("restAfter", ms / HOUR) })),
					]}
					presentation="dropdown"
					value={String(after.shown)}
				/>
			</RowList>
			<ErrorLine text={after.error} />
		</>
	);
}

const LIMITS = Array.from({ length: LIMIT_MAX }, (_, index) => {
	const value = String(index + 1);
	return { value, label: value };
});

/**
 * A choice saved as it is made, one after the other: `shown` is the newest one picked until it is saved or refused, so
 * the next pick builds on it.
 */
function usePick<T>(of: Owned | undefined, saved: T, save: (value: T, ctx: Context) => Promise<unknown>) {
	const { overlap, error } = useAction(of);
	const [picked, setPicked] = useState<{ readonly value: T }>();
	const last = useRef<Promise<unknown>>(undefined);
	const pick = (value: T) => {
		const mine = { value };
		const before = last.current;
		setPicked(mine);
		const saving = overlap(async (ctx) => {
			await before;
			await save(value, ctx);
		});
		last.current = saving;
		void saving.then(() => setPicked((now) => (now === mine ? undefined : now)));
	};
	return { shown: picked === undefined ? saved : picked.value, pick, error };
}

/** A line of text, saved with Enter or by leaving it; Escape puts back what is saved. */
function TextSetting({
	label,
	hint,
	value,
	max,
	of,
	onSave,
	part,
	required = false,
}: {
	readonly label: string;
	readonly hint: string | undefined;
	readonly value: string;
	readonly max: number;
	/** What `onSave` is a call of. */
	readonly of: Owned;
	readonly onSave: ((value: string, ctx: Context) => Promise<unknown>) | undefined;
	readonly part: string;
	/** Left empty, it goes back to what is saved. */
	readonly required?: boolean;
}) {
	const { overlap, error } = useAction(of);
	const [draft, setDraft] = useState<string>();
	// What is on its way: Enter, then leaving the field, saves once.
	const sent = useRef<string>(undefined);
	const save = () => {
		if (onSave === undefined || draft === undefined) return;
		const next = draft.trim();
		if (next === value || (required && next === "")) return setDraft(undefined);
		if (sent.current === next) return;
		sent.current = next;
		void overlap((ctx) => onSave(next, ctx)).then((result) => {
			if (sent.current === next) sent.current = undefined;
			// Refused, it stays as typed beside why. Typed on meanwhile, it is not saved yet.
			if (result.kind === "done") setDraft((now) => (now === draft ? undefined : now));
		});
	};
	return (
		<Field.Root className={styles.field}>
			<Field.Label>{label}</Field.Label>
			<Input
				autoComplete="off"
				data-captain-setting={part}
				maxLength={max}
				onBlur={save}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.nativeEvent.isComposing) save();
					if (event.key !== "Escape" || draft === undefined) return;
					// The field takes it: the next Escape closes the window.
					event.stopPropagation();
					setDraft(undefined);
				}}
				onValueChange={(typed: string) => setDraft(typed)}
				readOnly={onSave === undefined}
				value={draft ?? value}
			/>
			{hint === undefined ? null : <Field.Description>{hint}</Field.Description>}
			<ErrorLine text={error} />
		</Field.Root>
	);
}

/** The model, machine and folder of the captain's own chat, as its footer changes them. */
function ChatRows({ captain: { session, chat } }: { readonly captain: CaptainNow }) {
	const { t } = useMessages(messages);
	if (session === null) return <Text>{t("starting")}</Text>;
	return chat === undefined ? <Text>{t("chatAwaySettings")}</Text> : <ChatChoices session={session} />;
}

const MODEL = ["model"] as const;

function ChatChoices({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, undefined);
	const conversation = where.kind === "ready" ? where.key : undefined;
	const choice = useHeld(
		ConversationChoice,
		conversation === undefined ? undefined : { session, conversation },
		MODEL,
	);
	const agent = useSessionAgent(session, NO_READ);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const models = useSessionModels(session, "own");
	const model = usePick(configure, choice.kind === "ready" ? choice.held.data.model : null, async (next, ctx) =>
		conversation === undefined ? undefined : configure?.setModel({ conversation, model: next }, ctx),
	);
	const place = usePick(configure, where.kind === "ready" ? where.chosen : null, async (location, ctx) =>
		conversation === undefined ? undefined : configure?.moveLocation({ conversation, location }, ctx),
	);
	if (where.kind === "failed") return <ErrorLine text={where.error} />;
	if (choice.kind === "failed") return <ErrorLine text={choice.error} />;
	if (where.kind !== "ready" || choice.kind !== "ready") return null;
	return (
		<>
			<RowList>
				<ModelPicker
					models={models.kind === "ready" ? models.rows : undefined}
					onChange={configure === undefined ? undefined : model.pick}
					value={model.shown}
					variant="rows"
				/>
				<ValueRow
					control={
						<LocationPicker
							look="row"
							onChange={configure === undefined ? undefined : place.pick}
							value={place.shown}
							workspace={session}
						/>
					}
					label={t("worksIn")}
				/>
			</RowList>
			<ErrorLine text={models.kind === "failed" ? models.error : (model.error ?? place.error)} />
		</>
	);
}

const DEFAULTS = ["defaults"] as const;

/** What new crew sessions start with: the captain's place's own session defaults. */
function CrewDefaults({ workspace }: Place) {
	const { t } = useMessages(messages);
	const things = useThings(workspace, { kind: SessionDefaultsKind, from: "here" });
	const row = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(
		SessionDefaultsKind,
		workspace,
		row === undefined ? undefined : idOf(SessionDefaultsKind, row),
		DEFAULTS,
	);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const edit = held?.can.edit;
	const models = useSessionModels(workspace, "new");
	const model = usePick(held, held?.data.defaults.model ?? null, async (next, ctx) =>
		edit?.setFields({ model: next }, ctx),
	);
	const place = usePick(held, held?.data.defaults.location ?? null, async (location, ctx) =>
		edit?.setFields({ location }, ctx),
	);
	const refusals = [
		things.kind === "failed" ? things.error : hold.kind === "failed" ? hold.error : undefined,
		models.kind === "failed" ? models.error : undefined,
		model.error,
		place.error,
	].filter((error) => error !== undefined);
	return (
		<>
			{held === undefined ? null : (
				<>
					<ModelPicker
						models={models.kind === "ready" ? models.rows : undefined}
						onChange={edit === undefined ? undefined : model.pick}
						value={model.shown}
						variant="rows"
					/>
					<ValueRow
						control={
							<LocationPicker
								look="row"
								onChange={edit === undefined ? undefined : place.pick}
								takes="choice"
								value={place.shown}
								workspace={workspace}
							/>
						}
						label={t("worksIn")}
					/>
				</>
			)}
			{refusals.map((error) => (
				<li key={error}>
					<ErrorLine text={error} />
				</li>
			))}
		</>
	);
}

type Edit = Access<typeof CrewKind.contract, "edit">;

/**
 * The sessions the captain follows in people's projects, each with the way to end that; nothing while there are none.
 * Asked for as the window opens and after each change here: whether one is still followed is the server's to say.
 */
function Followed({ crew, edit }: { readonly crew: Owned; readonly edit: Edit }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [sessions, setSessions] = useState<readonly SessionId[]>([]);
	const names = useTargetNames({ workspaces: sessions }).workspaces;
	const { overlap, error } = useAction(crew);
	const { followed, unfollow } = edit;
	useEffect(() => {
		let current = true;
		void overlap((ctx) => followed({}, ctx)).then((reply) => {
			if (current && reply.kind === "done") setSessions(reply.value.sessions);
		});
		return () => {
			current = false;
		};
	}, [overlap, followed]);
	const stop = (session: SessionId) =>
		void overlap(async (ctx) => {
			await unfollow({ session }, ctx);
			return followed({}, ctx);
		}).then((reply) => {
			if (reply.kind === "done") setSessions(reply.value.sessions);
		});
	if (sessions.length === 0) return null;
	return (
		<section data-captain-settings-part="followed">
			<RowHeading>{t("followed")}</RowHeading>
			<RowNote>{t("followedNote")}</RowNote>
			<RowList>
				{sessions.map((session) => {
					const name = names.get(session)?.name;
					// One the reader can't open has no name here; whoever may edit can still end it.
					const label =
						name === undefined ? (
							t("someSession")
						) : (
							<a href={links.href({ kind: "workspace", workspace: session })}>{name}</a>
						);
					const end = (
						<Button aria-description={name} density="compact" hierarchy="tertiary" onClick={() => stop(session)}>
							{t("unfollow")}
						</Button>
					);
					return <ValueRow control={end} key={session} label={label} />;
				})}
			</RowList>
			<ErrorLine text={error} />
		</section>
	);
}

/** The captain's documents as the window lists them: how it works, then its notes. */
const OWN = ["rules", "crewRules", "plan", "decisions"] as const;

/** Links to the captain's own documents: what a person changes how it works with. */
function Documents({
	workspace,
	files,
}: Place & { readonly files: { readonly [file in (typeof OWN)[number]]?: ThingId | null } }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const things = useThings(workspace, { kind: DocumentKind, from: "here" });
	const rows = things.kind === "ready" ? things.rows : [];
	const own = OWN.map((file) => rows.find(({ thing }) => thing === files[file])).filter((row) => row !== undefined);
	if (own.length === 0) return null;
	return (
		<section data-captain-settings-part="documents">
			<RowHeading>{t("howItWorks")}</RowHeading>
			<RowNote>{t("howItWorksNote")}</RowNote>
			<RowList>
				{own.map(({ thing, name }) => (
					<ValueRow href={links.href({ kind: "thing", workspace, thing })} key={thing} label={name} />
				))}
			</RowList>
		</section>
	);
}
