// The card of a session a person asked their captain for (`SessionOffer`), in the chat, the Inbox and Needs you alike:
// its first message, and one button for each place it may go to. In a project it is made here, by the page, as the
// person who presses: their own make, with their own rights there. Then the captain is let follow it, and the request is
// answered with what was made.
//
// What a press made is kept in the browser until the request is answered (`Made`), so a press that failed half way, or a
// page loaded anew, makes no second session. One whose start failed is archived again; where that fails too, the next
// press goes on with it.

import { Button, ButtonLink, Heading, Text } from "@earendil-works/elanor-react";
import {
	bool,
	type Context,
	foldName,
	idOf,
	nul,
	obj,
	PI_WORKSPACE,
	type RolePlaceRow,
	SessionId,
	type Static,
	sessionOf,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type LocationChoiceOrNull, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	PickRow,
	plugin,
	type RequestFormProps,
	RowList,
	slotOf,
	useAction,
	useHost,
	useLinks,
	useMessages,
	useNames,
	usePageSlot,
	useRolePlaces,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useId, useMemo, useState } from "react";
import styles from "./captains.module.css";
import { Captain, CrewKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { type SessionOffer, Where } from "./offer.ts";
import { captainsPlugin } from "./plugin.ts";

type Input = Static<typeof SessionOffer.input>;
type Answer = Static<typeof SessionOffer.answer>;
type Props = RequestFormProps<Input, Answer>;

const NO_READ = [] as const;
const CHILDREN = ["children"] as const;

/** The offer's line in the Inbox, the card and the sheet. */
export function OfferDescription({ input }: { readonly input: Input }) {
	const { t } = useMessages(messages);
	return t("offerWhat", input.name);
}

export function OfferForm(props: Props) {
	const { input, mine, canAnswer, refreshing, status } = props;
	const { t } = useMessages(messages);
	const links = useLinks();
	const host = useHost();
	const open = status === "open";
	useEffect(() => {
		// Settled: nothing is left to go on with.
		if (!open) slotOf(host, Made, props.request).remove();
	}, [open, host, props.request]);
	const brief = (
		<details className={styles.brief}>
			<summary>{t("offerBrief")}</summary>
			<Text>{input.brief}</Text>
		</details>
	);
	if (mine !== undefined && mine !== null)
		return (
			<ButtonLink
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "workspace", workspace: mine.session })}
			>
				{t("offerOpen")}
			</ButtonLink>
		);
	if (!open) return null;
	// A reread keeps what was picked, hidden from presses.
	if (!canAnswer && !refreshing)
		return (
			<>
				{brief}
				<Text>{t("offerCantDecide")}</Text>
			</>
		);
	return (
		<div className={styles.offer} data-captain-offer={input.name} inert={refreshing}>
			{brief}
			<Choices {...props} />
		</div>
	);
}

/** The project the captain means among `rows`: by its name, else by its folder's. */
export function projectMeant(
	{ project, location }: Pick<Input, "project" | "location">,
	rows: readonly RolePlaceRow[],
): RolePlaceRow | undefined {
	const named = (name: string) => rows.filter((row) => foldName(row.name) === foldName(name));
	const folder =
		location?.kind === "folder" ? (location.location.folder.split(/[\\/]/).filter(Boolean).at(-1) ?? "") : "";
	for (const name of [project.trim(), folder]) {
		const found = name === "" ? [] : named(name);
		// Two of one name: the person says which.
		if (found.length === 1) return found[0];
	}
	return undefined;
}

/** What was made for an offer: a session, in which project, and whether it is started; `where` as the answer says it. */
const MadeSession = obj({ session: SessionId, project: WorkspaceId, where: Where, started: bool() });
type MadeSession = Static<typeof MadeSession>;

const Made = plugin(captainsPlugin.name).pageSlot<MadeSession | null>("offer-made", {
	initial: null,
	stored: { version: 1, schema: union([MadeSession, nul()]) },
});

/**
 * Tells the request what was started, or that the person wants neither. Making or archiving a session has Pi read the
 * request again, and it takes no reply meanwhile: it is sent once it does.
 */
function useTold({ answer, decline, canAnswer, refreshing, pending, failed }: Props, made: MadeSession | null) {
	// The one told already: a refusal waits for another press.
	const [told, setTold] = useState<SessionId>();
	const session = made?.started ? made.session : undefined;
	const where = made?.where;
	useEffect(() => {
		if (session === undefined || where === undefined || told === session) return;
		if (!canAnswer || refreshing || pending) return;
		setTold(session);
		void answer({ where, session });
	}, [session, where, told, canAnswer, refreshing, pending, answer]);
	const [neither, setNeither] = useState(false);
	useEffect(() => {
		if (!neither || !canAnswer || refreshing || pending) return;
		setNeither(false);
		void decline();
	}, [neither, canAnswer, refreshing, pending, decline]);
	return { neither: () => setNeither(true), failed: failed && told !== undefined, again: () => setTold(undefined) };
}

function Choices(props: Props) {
	const { input, pending } = props;
	const [made, setMade] = usePageSlot(Made, props.request);
	const told = useTold(props, made);
	const { t } = useMessages(messages);
	const links = useLinks();
	if (made?.started !== true)
		return <Places onNeither={told.neither} input={input} made={made} onMade={setMade} pending={pending} />;
	return (
		<div className={styles.acts}>
			<ButtonLink
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "workspace", workspace: made.session })}
			>
				{t("offerOpen")}
			</ButtonLink>
			{told.failed ? (
				<>
					<ErrorLine text={t("offerNotTold")} />
					<Button density="compact" hierarchy="secondary" onClick={told.again} pending={pending}>
						{t("retry")}
					</Button>
				</>
			) : null}
		</div>
	);
}

function Places({
	input,
	onNeither,
	pending,
	made,
	onMade,
}: Pick<Props, "input" | "pending"> & {
	readonly onNeither: () => void;
	readonly made: MadeSession | null;
	readonly onMade: (made: MadeSession | null) => void;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const places = useRolePlaces(PI_WORKSPACE, { containers: true, makes: SessionWorkspace });
	const rows = useMemo(
		() => (places.kind === "ready" ? places.rows.filter(({ kind }) => kind !== Captain.name) : []),
		[places],
	);
	const meant = useMemo(() => projectMeant(input, rows)?.workspace, [input, rows]);
	const [picked, setPicked] = useState<WorkspaceId>();
	const project = picked ?? meant;
	const [folder, setFolder] = useState<LocationChoiceOrNull>();
	const nearest = useNearestDefaults(project ?? input.captain);
	// Cast: a folder may still be as typed (`~/web`); the server places it at the make.
	const asked = input.location as LocationChoiceOrNull;
	// The captain's folder is for the project it means; another project has its own.
	const usual = nearest.kind === "ready" ? (nearest.defaults?.location ?? null) : undefined;
	const location = folder !== undefined ? folder : asked !== null && project === meant ? asked : usual;
	const things = useThings(input.captain, { kind: CrewKind, from: "here" });
	const row = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, input.captain, row === undefined ? undefined : idOf(CrewKind, row), NO_READ);
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const place = useWorkspace(project, NO_READ);
	// Where a session made before stands: its own project, whichever is picked now.
	const before = useWorkspace(made?.project, CHILDREN);
	const left =
		before.kind === "ready" && before.held.data.children.rows.some((row) => row.workspace === made?.session);
	const make = place.kind === "ready" ? place.held.can.make : undefined;
	const inProject = useAction(place.kind === "ready" ? place.held : undefined);
	const inCrew = useAction(edit);
	// Pressed only once it is known whether something is left of an earlier press.
	const waiting = made !== null && before.kind === "loading";
	const busy = inProject.pending || inCrew.pending || pending;
	const model = input.model === null ? {} : { model: input.model };
	/** Archives what a press made that didn't start, as the person; refused, it stays for the next press to go on with. */
	const takeBack = async (ctx: Context) => {
		if (made === null) return;
		if (left && before.kind === "ready")
			await before.held.can.move?.archiveWorkspace({ workspace: made.session, archived: true }, ctx);
		onMade(null);
	};
	const startInProject = () =>
		void inProject.run(async (ctx) => {
			if (make === undefined || edit === undefined || project === undefined || location === undefined) return;
			let session = left && made?.project === project ? made.session : undefined;
			if (session === undefined) {
				await takeBack(ctx);
				const asked = { kind: SessionWorkspace.name, name: input.name, input: { location, ...model } };
				session = sessionOf((await make.makeWorkspace(asked, ctx)).workspace);
				onMade({ session, project, where: "project", started: false });
			}
			// Where this fails the server archives the session, if it can: then it is no longer in its project.
			await edit.follow({ session, brief: input.brief }, ctx);
			onMade({ session, project, where: "project", started: true });
		});
	const startInCrew = () =>
		void inCrew.run(async (ctx) => {
			if (edit === undefined) return;
			await takeBack(ctx);
			const at = input.location === null ? {} : { location: input.location };
			const { session } = await edit.startCrew({ name: input.name, brief: input.brief, ...at, ...model }, ctx);
			onMade({ session, project: input.captain, where: "crew", started: true });
		});
	const neither = () =>
		void inCrew.run(async (ctx) => {
			await takeBack(ctx);
			onNeither();
		});
	const label = useId();
	const crewLabel = useId();
	return (
		<>
			<section aria-labelledby={label} className={styles.choice} data-captain-offer-project="">
				<Heading id={label} level={4} size={6}>
					{t("offerProject")}
				</Heading>
				<Text className={styles.about}>{t("offerProjectWhat")}</Text>
				<RowList>
					<PickRow
						label={t("offerPlace")}
						onPick={(next) => {
							setPicked(next as WorkspaceId);
							setFolder(undefined);
						}}
						options={rows.map((row) => ({
							value: row.workspace as string,
							label: names.place(row.kind, row.name),
						}))}
						placeholder={t("offerPick")}
						value={project ?? ""}
					/>
					{project === undefined || location === undefined ? null : (
						<ValueRow
							control={
								<LocationPicker
									look="row"
									onChange={setFolder}
									takes="choice"
									value={location}
									workspace={project}
								/>
							}
							label={t("worksIn")}
						/>
					)}
				</RowList>
				<Button
					data-captain-offer-start="project"
					disabled={
						make === undefined || edit === undefined || location === undefined || waiting || inCrew.pending
					}
					hierarchy={input.wants === "crew" ? "secondary" : "primary"}
					onClick={startInProject}
					pending={inProject.pending}
				>
					{t("offerStart")}
				</Button>
				{left && made?.started === false && !inProject.pending ? <Text>{t("offerHalfWay")}</Text> : null}
				<ErrorLine text={places.kind === "failed" ? places.error : inProject.error} />
			</section>
			<section aria-labelledby={crewLabel} className={styles.choice} data-captain-offer-crew="">
				<Heading id={crewLabel} level={4} size={6}>
					{t("offerCrew")}
				</Heading>
				<Text className={styles.about}>{t("offerCrewWhat")}</Text>
				<RowList>
					<CrewPlace asked={asked} captain={input.captain} />
				</RowList>
				<div className={styles.acts}>
					<Button
						data-captain-offer-start="crew"
						disabled={edit === undefined || waiting || inProject.pending}
						hierarchy={input.wants === "crew" ? "primary" : "secondary"}
						onClick={startInCrew}
						pending={inCrew.pending}
					>
						{t("offerStartCrew")}
					</Button>
					<Button disabled={busy || waiting} hierarchy="tertiary" onClick={neither}>
						{t("offerDecline")}
					</Button>
				</div>
				<ErrorLine text={inCrew.error} />
			</section>
		</>
	);
}

/** The machine and folder a crew session would work in: what the captain named, else its crew's usual one. */
function CrewPlace({ asked, captain }: { readonly asked: LocationChoiceOrNull; readonly captain: WorkspaceId }) {
	const { t } = useMessages(messages);
	const nearest = useNearestDefaults(captain);
	if (asked === null && nearest.kind !== "ready") return null;
	const usual = nearest.kind === "ready" ? (nearest.defaults?.location ?? null) : null;
	return (
		<ValueRow
			control={<LocationPicker look="row" takes="choice" value={asked ?? usual} workspace={captain} />}
			label={t("worksIn")}
		/>
	);
}
