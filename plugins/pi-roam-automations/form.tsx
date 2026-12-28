// The form of an automation, new or changed: what it does, when, and where. The server checks it as the person and says
// when it would run next, so the page keeps no calendar of its own.

import { Button, Field, Heading, Input, SegmentedControl, Text, TextArea } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type LocationChoiceOrNull, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	PickRow,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	useNames,
	useRolePlaces,
	useSelection,
	useTargetNames,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import styles from "./automations.module.css";
import { CommandPart, commandOf, typedCommandOf, useUsualFolder } from "./command-part.tsx";
import { messages } from "./messages.ts";
import { type Calls, ownZone, repositoryOf, useGitHub } from "./on-page.ts";
import { type AutomationId, type AutomationRow, type GitHubState, NAME_MAX, type Target } from "./own.ts";
import { AllSessions } from "./selections.ts";
import { placeAt } from "./told.tsx";
import type { GitHubWhen, When } from "./when.ts";

export type Day = Extract<When, { kind: "clock" }>["days"][number];
export const DAYS: readonly Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const UNITS = { minutes: 1, hours: 60, daysUnit: 1440 } as const;
type Unit = keyof typeof UNITS;

const NO_FILTER = {};

/** What is typed of when it runs: each way keeps its own while another shows. */
type Typed = {
	readonly kind: When["kind"];
	readonly day: string;
	readonly time: string;
	readonly days: readonly Day[];
	readonly zone: string;
	readonly count: string;
	readonly unit: Unit;
	readonly repository: string;
	readonly event: GitHubWhen["event"];
	readonly branch: string;
};

function typedOf(when: When | undefined): Typed {
	const first: Typed = {
		kind: "clock",
		day: "",
		time: "09:00",
		days: DAYS.slice(0, 5),
		zone: ownZone(),
		count: "1",
		unit: "hours",
		repository: "",
		event: "checks",
		branch: "",
	};
	if (when === undefined) return first;
	if (when.kind === "github")
		return { ...first, kind: "github", repository: repositoryOf(when), event: when.event, branch: when.branch };
	if (when.kind !== "every") return { ...first, ...when };
	const { minutes } = when;
	const unit: Unit = minutes % UNITS.daysUnit === 0 ? "daysUnit" : minutes % UNITS.hours === 0 ? "hours" : "minutes";
	return { ...first, kind: "every", count: String(minutes / UNITS[unit]), unit };
}

/** `typed` as when it runs, or what is missing. */
function whenOf(typed: Typed): When | "day" | "time" | "days" | "count" | "repository" | "branch" {
	const { kind, day, time, days, zone, count, unit } = typed;
	if (kind === "github") return gitHubOf(typed);
	if (kind === "every") {
		const minutes = /^\d{1,6}$/.test(count.trim()) ? Number(count) * UNITS[unit] : 0;
		return minutes < 15 || minutes > 90 * UNITS.daysUnit ? "count" : { kind, minutes };
	}
	if (!/^\d\d:\d\d$/.test(time)) return "time";
	if (kind === "once") return day === "" ? "day" : { kind, day, time, zone: zone.trim() };
	return days.length === 0 ? "days" : { kind, time, days: [...days], zone: zone.trim() };
}

/** `owner/name`, with a host before it or as an address in the browser; the branch only where it means something. */
function gitHubOf({ repository, event, branch }: Typed): GitHubWhen | "repository" | "branch" {
	const found =
		/^(?:https?:\/\/)?(?:([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+)\/)?([a-z0-9][\w.-]*)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/i.exec(
			repository.trim(),
		);
	if (found === null) return "repository";
	const [, host = "github.com", owner, repo] = found;
	const only = event === "checks" ? branch.trim() : "";
	if (/[\s~^:?*[\\]/.test(only) || only.length > 200) return "branch";
	return { kind: "github", host: host.toLowerCase(), owner: owner!, repo: repo!, event, branch: only };
}

type FormProps = {
	readonly calls: Calls;
	/** The place the page is seen from. */
	readonly workspace: WorkspaceId;
	/** The one changed; left out: a new one. */
	readonly row?: AutomationRow;
	readonly onCancel: () => void;
	readonly onSaved: (automation: AutomationId) => void;
};

export function AutomationForm({ calls, row, onCancel, onSaved }: FormProps) {
	const { t } = useMessages(messages);
	const action = useAction(calls);
	const [name, setName] = useState(row?.name ?? "");
	const [task, setTask] = useState(row?.task ?? "");
	const [typed, setTyped] = useState(() => typedOf(row?.when));
	const [archive, setArchive] = useState(row?.archive ?? true);
	const [target, setTarget] = useState<Target | Target["kind"]>(row?.target ?? "new");
	const [command, setCommand] = useState(() => typedCommandOf(row?.command ?? null));
	const usualFolder = useUsualFolder(target);
	// What is missing is said once the person tried.
	const [tried, setTried] = useState(false);
	const github = useGitHub();
	const state = github.kind === "ready" ? github.value : undefined;
	const when = whenOf(typed);
	// What an agent set runs none, and one that has its reason already needs none.
	const takesCommand = row?.owner.kind !== "agent" && (typed.kind === "clock" || typed.kind === "every");
	const first = takesCommand && command.on ? commandOf(command, usualFolder) : null;
	const move = (next: Target | Target["kind"]) => {
		// A folder of the place before may not be there in another.
		if (typeof target !== "string" && (typeof next === "string" || placeAt(next) !== placeAt(target)))
			setCommand({ ...command, location: null });
		setTarget(next);
	};
	const missing =
		name.trim() === ""
			? "name"
			: task.trim() === ""
				? "task"
				: typed.kind === "github" && state !== undefined && state !== "ready"
					? "github"
					: typeof when === "string"
						? when
						: typeof target === "string"
							? target === "new"
								? "place"
								: "session"
							: typeof first === "string"
								? first
								: undefined;
	const save = () => {
		setTried(true);
		if (missing !== undefined || typeof when === "string" || typeof target === "string" || typeof first === "string")
			return;
		void action.run(async (ctx) => {
			const words = { name: name.trim(), task: task.trim(), when, archive };
			const runs = first === null ? {} : { command: first };
			if (row === undefined)
				return onSaved((await calls.make({ draft: { ...words, ...runs, target } }, ctx)).automation);
			// The target only when it changed: what its place had when it was set is judged again at each run.
			const moved = target === row.target ? {} : { target };
			await calls.change({ automation: row.automation, ...words, ...moved, command: first }, ctx);
			onSaved(row.automation);
		});
	};
	// Drawn once all its rows are known, so none comes in above another as somebody reaches for it.
	const loaded = useLoaded(typeof target === "string" || target.kind !== "new" ? undefined : target.place);
	if (!loaded || github.kind === "loading") return null;
	return (
		<form
			className={styles.form}
			data-automation-form=""
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<Heading level={1} size={4}>
				{t(row === undefined ? "newTitle" : "editTitle")}
			</Heading>
			<Field.Root className={styles.field}>
				<Field.Label>{t("name")}</Field.Label>
				<Input maxLength={NAME_MAX} onValueChange={(value: string) => setName(value)} value={name} />
				<Field.Description>{t("nameHint")}</Field.Description>
			</Field.Root>
			<Field.Root className={styles.field}>
				<Field.Label>{t("task")}</Field.Label>
				<TextArea onValueChange={(value: string) => setTask(value)} rows={6} value={task} />
				<Field.Description>{t("taskHint")}</Field.Description>
			</Field.Root>
			<WhenPart
				calls={calls}
				github={row?.owner.kind === "agent" ? "notOwner" : (state ?? "notOwner")}
				onChange={setTyped}
				typed={typed}
				when={typeof when === "string" ? undefined : when}
			/>
			{row?.owner.kind === "agent" ? (
				<Text className={styles.quiet}>{t("byAgent")}</Text>
			) : (
				<WherePart archive={archive} onArchive={setArchive} onChange={move} target={target} />
			)}
			{takesCommand ? (
				<CommandPart calls={calls} onChange={setCommand} target={target} typed={command} usual={usualFolder} />
			) : null}
			<Text className={styles.quiet}>{t("rights")}</Text>
			<ErrorLine text={tried && missing !== undefined ? t("missing", missing) : action.error} />
			<div className={styles.acts}>
				<Button data-automation-save="" hierarchy="primary" pending={action.pending} type="submit">
					{t(row === undefined ? "create" : "save")}
				</Button>
				<Button hierarchy="tertiary" onClick={onCancel}>
					{t("cancel")}
				</Button>
			</div>
		</form>
	);
}

/** Whether what the form's rows stand on has come, or failed; from then on it stays so. */
function useLoaded(place: WorkspaceId | undefined): boolean {
	const places = useRolePlaces(PI_WORKSPACE, { containers: true, makes: SessionWorkspace });
	const sessions = useSelection(AllSessions, { workspace: PI_WORKSPACE });
	const nearest = useNearestDefaults(place ?? PI_WORKSPACE);
	const models = useSessionModels(place ?? PI_WORKSPACE, "new");
	const now = ![places, sessions, nearest, models].some(({ kind }) => kind === "loading");
	const [loaded, setLoaded] = useState(false);
	useEffect(() => {
		if (now) setLoaded(true);
	}, [now]);
	return loaded || now;
}

/** A choice among a few ways, under its name. */
export function Ways<K extends string>({
	label,
	ways,
	value,
	onPick,
	children,
}: {
	readonly label: string;
	readonly ways: readonly (readonly [K, string])[];
	readonly value: K;
	readonly onPick: (way: K) => void;
	readonly children: ReactNode;
}) {
	const id = useId();
	return (
		<section aria-labelledby={id} className={styles.part}>
			<Heading id={id} level={2} size={6}>
				{label}
			</Heading>
			<SegmentedControl.Root
				aria-labelledby={id}
				className={styles.ways}
				// A press on the one chosen would clear it: one always is.
				onValueChange={([next]) => next !== undefined && onPick(next as K)}
				value={[value]}
			>
				{ways.map(([way, words]) => (
					<SegmentedControl.Item data-automation-way={way} key={way} value={way}>
						{words}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			{children}
		</section>
	);
}

/** The browser's own field for a day or a time, in Elanor's look. */
export function Clocked({
	label,
	type,
	value,
	onChange,
}: {
	readonly label: string;
	readonly type: "date" | "time";
	readonly value: string;
	readonly onChange: (value: string) => void;
}) {
	return (
		<Field.Root className={styles.clocked}>
			<Field.Label>{label}</Field.Label>
			<Input
				onValueChange={(next: string) => onChange(next)}
				render={(props) => <input {...props} type={type} />}
				value={value}
			/>
		</Field.Root>
	);
}

export function ZoneField({ value, onChange }: { readonly value: string; readonly onChange: (zone: string) => void }) {
	const { t } = useMessages(messages);
	const zones = useId();
	const zoneNames = useMemo(() => Intl.supportedValuesOf("timeZone"), []);
	return (
		<Field.Root className={styles.short}>
			<Field.Label>{t("zone")}</Field.Label>
			<Input
				autoComplete="off"
				list={zones}
				onValueChange={(next: string) => onChange(next)}
				spellCheck={false}
				value={value}
			/>
			<datalist id={zones}>
				{zoneNames.map((name) => (
					<option key={name} value={name} />
				))}
			</datalist>
		</Field.Root>
	);
}

export function DayPicker({
	days,
	onChange,
}: {
	readonly days: readonly Day[];
	readonly onChange: (days: readonly Day[]) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<fieldset aria-label={t("days")} className={styles.days}>
			{DAYS.map((day, index) => {
				const on = days.includes(day);
				const next = on ? days.filter((each) => each !== day) : [...days, day];
				return (
					<button
						aria-pressed={on}
						className={styles.day}
						data-automation-day={day}
						key={day}
						onClick={() => onChange(DAYS.filter((each) => next.includes(each)))}
						type="button"
					>
						{t("weekday", index)}
					</button>
				);
			})}
		</fieldset>
	);
}

/** How long typing rests before the server is asked for the next runs, in ms. */
const REST = 250;

function WhenPart({
	typed,
	when,
	calls,
	github,
	onChange,
}: {
	readonly github: GitHubState;
	readonly typed: Typed;
	readonly when: When | undefined;
	readonly calls: Calls;
	readonly onChange: (typed: Typed) => void;
}) {
	const { t } = useMessages(messages);
	const { overlap } = useAction(calls);
	const [next, setNext] = useState<{ readonly times: string; readonly error?: string }>();
	const asked = when === undefined || when.kind === "github" ? undefined : JSON.stringify(when);
	useEffect(() => {
		if (asked === undefined) return setNext(undefined);
		let current = true;
		const timer = setTimeout(() => {
			void overlap((ctx) => calls.preview({ when: JSON.parse(asked) as When }, ctx)).then((reply) => {
				if (!current) return;
				if (reply.kind === "done") setNext({ times: reply.value.times.join() });
				else if (reply.kind === "failed") setNext({ times: "", error: reply.error });
			});
		}, REST);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [asked, calls, overlap]);
	const set = (more: Partial<Typed>) => onChange({ ...typed, ...more });
	const time = (
		<Clocked
			label={t("time")}
			onChange={(value) => set({ time: value.slice(0, 5) })}
			type="time"
			value={typed.time}
		/>
	);
	const zone = <ZoneField onChange={(value) => set({ zone: value })} value={typed.zone} />;
	return (
		<Ways
			label={t("when")}
			onPick={(kind) => set({ kind })}
			value={typed.kind}
			ways={[
				["clock", t("whenClock")],
				["every", t("whenEvery")],
				["once", t("whenOnce")],
				// GitHub is read with the owner's account: nobody else can choose it.
				...(github === "notOwner" && typed.kind !== "github" ? [] : ([["github", t("whenGitHub")]] as const)),
			]}
		>
			{typed.kind === "github" ? (
				<GitHubPart onChange={set} state={github} typed={typed} />
			) : typed.kind === "clock" ? (
				<>
					<DayPicker days={typed.days} onChange={(days) => set({ days })} />
					<div className={styles.fields}>
						{time}
						{zone}
					</div>
				</>
			) : typed.kind === "once" ? (
				<div className={styles.fields}>
					<Clocked label={t("day")} onChange={(day) => set({ day })} type="date" value={typed.day} />
					{time}
					{zone}
				</div>
			) : (
				<>
					<div className={styles.fields}>
						<Field.Root className={styles.short}>
							<Field.Label>{t("count")}</Field.Label>
							<Input
								inputMode="numeric"
								onValueChange={(value: string) => set({ count: value })}
								value={typed.count}
							/>
						</Field.Root>
						<SegmentedControl.Root
							aria-label={t("unit")}
							className={styles.units}
							onValueChange={([unit]) => unit !== undefined && set({ unit: unit as Unit })}
							value={[typed.unit]}
						>
							{(Object.keys(UNITS) as Unit[]).map((unit) => (
								<SegmentedControl.Item key={unit} value={unit}>
									{t(unit)}
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					</div>
					<Text className={styles.quiet}>{t("everyHint")}</Text>
				</>
			)}
			{/* Its room is there before it is: it comes a moment late, and what stands below mustn't move. */}
			{typed.kind === "github" ? null : (
				<div className={styles.previewRoom}>
					{next?.error !== undefined ? (
						<ErrorLine text={next.error} />
					) : next === undefined || next.times === "" ? null : (
						<output className={styles.preview} data-automation-preview="">
							{t("preview", next.times)}
						</output>
					)}
				</div>
			)}
		</Ways>
	);
}

/** What happens on GitHub, and where; or why that can't be chosen now. */
function GitHubPart({
	typed: { branch, event, repository },
	state,
	onChange,
}: {
	readonly typed: Typed;
	readonly state: GitHubState;
	readonly onChange: (more: Partial<Typed>) => void;
}) {
	const { t } = useMessages(messages);
	if (state !== "ready")
		return (
			<Text className={styles.why} data-automation-github={state}>
				{state === "notOwner" ? t("ownerOnly") : t("cantOffer", state)}
			</Text>
		);
	const field = (label: string, hint: string, value: string, change: (value: string) => void) => (
		<Field.Root className={styles.field}>
			<Field.Label>{label}</Field.Label>
			<Input
				autoCapitalize="none"
				autoComplete="off"
				onValueChange={(next: string) => change(next)}
				spellCheck={false}
				value={value}
			/>
			<Field.Description>{hint}</Field.Description>
		</Field.Root>
	);
	return (
		<>
			<SegmentedControl.Root
				aria-label={t("happens")}
				className={styles.ways}
				onValueChange={([next]) => next !== undefined && onChange({ event: next as GitHubWhen["event"] })}
				value={[event]}
			>
				<SegmentedControl.Item data-automation-event="checks" value="checks">
					{t("checksFail")}
				</SegmentedControl.Item>
				<SegmentedControl.Item data-automation-event="review" value="review">
					{t("reviewWanted")}
				</SegmentedControl.Item>
			</SegmentedControl.Root>
			{field(t("repository"), t("repositoryHint"), repository, (value) => onChange({ repository: value }))}
			{event === "checks"
				? field(t("branch"), t("branchHint"), branch, (value) => onChange({ branch: value }))
				: null}
			<Text className={styles.quiet}>{t("githubHint")}</Text>
		</>
	);
}

type Archiving = { readonly archive: boolean; readonly onArchive: (archive: boolean) => void };

function WherePart({
	target,
	onChange,
	...archiving
}: Archiving & {
	readonly target: Target | Target["kind"];
	readonly onChange: (target: Target | Target["kind"]) => void;
}) {
	const { t } = useMessages(messages);
	const kind = typeof target === "string" ? target : target.kind;
	return (
		<Ways
			label={t("where")}
			onPick={(next) => next !== kind && onChange(next)}
			value={kind}
			ways={[
				["new", t("whereNew")],
				["session", t("whereSession")],
			]}
		>
			{kind === "new" ? (
				<NewSession
					{...archiving}
					onChange={onChange}
					target={typeof target === "string" || target.kind !== "new" ? undefined : target}
				/>
			) : (
				<OwnSession
					onPick={(session) => onChange({ kind: "session", session })}
					session={typeof target === "string" || target.kind !== "session" ? undefined : target.session}
				/>
			)}
		</Ways>
	);
}

type NewTarget = Extract<Target, { kind: "new" }>;

function NewSession({
	target,
	onChange,
	archive,
	onArchive,
}: Archiving & {
	readonly target: NewTarget | undefined;
	readonly onChange: (target: NewTarget) => void;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const places = useRolePlaces(PI_WORKSPACE, { containers: true, makes: SessionWorkspace });
	const rows = places.kind === "ready" ? places.rows : [];
	return (
		<>
			<RowList>
				<PickRow
					data={{ "data-automation-place": "" }}
					label={t("place")}
					// Another place has its own folder and models.
					onPick={(place) => onChange({ kind: "new", place: place as WorkspaceId, location: null, model: null })}
					options={rows.map(({ workspace, kind, name }) => ({
						value: workspace as string,
						label: names.place(kind, name),
					}))}
					placeholder={t("pickPlace")}
					value={target?.place ?? ""}
				/>
				{target === undefined ? null : <InPlace onChange={onChange} target={target} />}
				<SwitchRow
					checked={archive}
					data={{ "data-automation-archive": "" }}
					description={t("archiveHint")}
					label={t("archive")}
					onChange={onArchive}
				/>
			</RowList>
			{places.kind === "failed" ? <ErrorLine text={places.error} /> : null}
			<Text className={styles.quiet}>{t("newHint")}</Text>
		</>
	);
}

/** The machine, folder and model of the new sessions: what is chosen, else the place's own. */
function InPlace({ target, onChange }: { readonly target: NewTarget; readonly onChange: (target: NewTarget) => void }) {
	const { t } = useMessages(messages);
	const { place, location, model } = target;
	const nearest = useNearestDefaults(place);
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const models = useSessionModels(place, "new");
	if (nearest.kind === "failed") return <ErrorLine text={nearest.error} />;
	if (nearest.kind !== "ready" || models.kind === "loading")
		// Another place was picked: its rows keep their room until they come.
		return (
			<>
				<ValueRow label={t("worksIn")} />
				<ValueRow label={t("model")} />
			</>
		);
	return (
		<>
			<ValueRow
				control={
					<LocationPicker
						look="row"
						onChange={(next) => onChange({ ...target, location: next })}
						takes="choice"
						// Cast: one an agent named may still be as typed (`~/web`); the server places it as it is saved.
						value={(location as LocationChoiceOrNull) ?? defaults?.location ?? null}
						workspace={place}
					/>
				}
				label={t("worksIn")}
			/>
			<ModelPicker
				models={models.kind === "ready" ? models.rows : undefined}
				onChange={(next: ModelChoice) => onChange({ ...target, model: next })}
				value={model ?? defaults?.model ?? null}
				variant="rows"
			/>
		</>
	);
}

function OwnSession({
	session,
	onPick,
}: {
	readonly session: SessionId | undefined;
	readonly onPick: (session: SessionId) => void;
}) {
	const { t } = useMessages(messages);
	const sessions = useSelection(AllSessions, { workspace: PI_WORKSPACE });
	const more = useAction();
	// Pi gives that list only to who has a role in all of it: with one in some places, theirs are found by these.
	const places = useRolePlaces(PI_WORKSPACE, NO_FILTER);
	const own = places.kind === "ready" && sessions.kind === "unavailable" ? places.rows : [];
	const rows =
		sessions.kind === "ready"
			? sessions.rows
			: own
					.filter(({ kind, role }) => kind === SessionWorkspace.name && role !== "viewer")
					// Its path ends with itself.
					.map(({ workspace, name, path }) => ({
						row: workspace,
						name,
						parent: path.at(-2)?.workspace ?? workspace,
					}));
	// The one chosen may be past the sessions listed.
	const chosen = session as string | undefined as WorkspaceId | undefined;
	const names = useTargetNames({
		workspaces: [...rows.map(({ parent }) => parent), ...(chosen === undefined ? [] : [chosen])],
	});
	const options = rows.map(({ row, name, parent }) => {
		const at = names.workspaces.get(parent)?.name;
		return { value: row as string, label: at === undefined ? name : `${name} · ${at}` };
	});
	if (chosen !== undefined && !options.some(({ value }) => value === chosen))
		options.unshift({ value: chosen, label: names.workspaces.get(chosen)?.name ?? t("unknownSession") });
	return (
		<>
			<RowList>
				<PickRow
					data={{ "data-automation-session": "" }}
					label={t("session")}
					onPick={(next) => onPick(next as SessionId)}
					options={options}
					placeholder={t("pickSession")}
					value={chosen ?? ""}
				/>
			</RowList>
			{sessions.kind === "ready" && sessions.moreAfter ? (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => void more.run((ctx) => sessions.more(ctx))}
					pending={more.pending}
				>
					{t("moreSessions")}
				</Button>
			) : null}
			{sessions.kind === "failed" ? <ErrorLine text={sessions.error} /> : null}
			<Text className={styles.quiet}>{t("sessionHint")}</Text>
		</>
	);
}
