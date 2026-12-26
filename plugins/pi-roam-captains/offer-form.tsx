// The card of a session a person asked their captain for (`SessionOffer`), in the chat, the Inbox and Needs you alike:
// its first message, and one button for each place it may go to. In a project it is made here, by the page, as the
// person who presses: their own make, with their own rights there. Then the captain is let follow it, and the request is
// answered with what was made. A press that got half way goes on from there when it is pressed again.

import { Button, ButtonLink, Heading, Text } from "@earendil-works/elanor-react";
import {
	foldName,
	idOf,
	PI_WORKSPACE,
	type RolePlaceRow,
	type SessionId,
	type Static,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type LocationChoiceOrNull, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	PickRow,
	type RequestFormProps,
	RowList,
	useAction,
	useLinks,
	useMessages,
	useNames,
	useRolePlaces,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./captains.module.css";
import { Captain, CrewKind } from "./contract.ts";
import { messages } from "./messages.ts";
import type { SessionOffer } from "./offer.ts";

type Input = Static<typeof SessionOffer.input>;
type Answer = Static<typeof SessionOffer.answer>;
type Props = RequestFormProps<Input, Answer>;

const NO_READ = [] as const;

/** The offer's line in the Inbox, the card and the sheet. */
export function OfferDescription({ input }: { readonly input: Input }) {
	const { t } = useMessages(messages);
	return t("offerWhat", input.name);
}

export function OfferForm(props: Props) {
	const { input, mine, canAnswer, refreshing, status } = props;
	const { t } = useMessages(messages);
	const links = useLinks();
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
	if (status !== "open") return null;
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

/**
 * What was started, told to the request. Starting a session has Pi read the request again, and it takes no answer
 * meanwhile: it is sent once it does.
 */
function useStarted({ answer, canAnswer, refreshing, pending }: Props) {
	const [started, setStarted] = useState<Answer>();
	const [toSend, setToSend] = useState<Answer>();
	useEffect(() => {
		if (toSend === undefined || !canAnswer || refreshing || pending) return;
		setToSend(undefined);
		void answer(toSend);
	}, [toSend, canAnswer, refreshing, pending, answer]);
	return {
		started,
		tell: (now: Answer) => {
			setStarted(now);
			setToSend(now);
		},
	};
}

function Choices(props: Props) {
	const { input, decline, pending } = props;
	const { started, tell } = useStarted(props);
	const { t } = useMessages(messages);
	const links = useLinks();
	if (started === undefined) return <Places decline={decline} input={input} onStarted={tell} pending={pending} />;
	return (
		<div className={styles.acts}>
			<ButtonLink
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "workspace", workspace: started.session })}
			>
				{t("offerOpen")}
			</ButtonLink>
			{props.failed ? (
				<>
					<ErrorLine text={t("offerNotTold")} />
					<Button density="compact" hierarchy="secondary" onClick={() => tell({ ...started })} pending={pending}>
						{t("retry")}
					</Button>
				</>
			) : null}
		</div>
	);
}

function Places({
	input,
	decline,
	pending,
	onStarted,
}: Pick<Props, "input" | "decline" | "pending"> & { readonly onStarted: (started: Answer) => void }) {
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
	const make = place.kind === "ready" ? place.held.can.make : undefined;
	const inProject = useAction(place.kind === "ready" ? place.held : undefined);
	const inCrew = useAction(edit);
	// Made already by a press that failed after it, and where.
	const made = useRef<{ readonly project: WorkspaceId; readonly session: SessionId }>(undefined);
	const busy = inProject.pending || inCrew.pending || pending;
	const model = input.model === null ? {} : { model: input.model };
	const startInProject = () =>
		void inProject.run(async (ctx) => {
			if (make === undefined || edit === undefined || project === undefined || location === undefined) return;
			if (made.current?.project !== project) {
				const asked = { kind: SessionWorkspace.name, name: input.name, input: { location, ...model } };
				made.current = { project, session: sessionOf((await make.makeWorkspace(asked, ctx)).workspace) };
			}
			const { session } = made.current;
			await edit.follow({ session, brief: input.brief }, ctx);
			onStarted({ where: "project", session });
		});
	const startInCrew = () =>
		void inCrew.run(async (ctx) => {
			if (edit === undefined) return;
			const at = input.location === null ? {} : { location: input.location };
			const { session } = await edit.startCrew({ name: input.name, brief: input.brief, ...at, ...model }, ctx);
			onStarted({ where: "crew", session });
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
					disabled={make === undefined || edit === undefined || location === undefined || inCrew.pending}
					hierarchy={input.wants === "crew" ? "secondary" : "primary"}
					onClick={startInProject}
					pending={inProject.pending}
				>
					{t("offerStart")}
				</Button>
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
						disabled={edit === undefined || inProject.pending}
						hierarchy={input.wants === "crew" ? "primary" : "secondary"}
						onClick={startInCrew}
						pending={inCrew.pending}
					>
						{t("offerStartCrew")}
					</Button>
					<Button disabled={busy} hierarchy="tertiary" onClick={() => void decline()}>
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
