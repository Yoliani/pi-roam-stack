// A captain's own screen: its chat, the coding app's whole session frame, under its face, name and line, its crew at
// work, its crew limit and its documents.

import { ButtonLink, Dropdown, Heading, Text } from "@earendil-works/elanor-react";
import { compareNames, idOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useLinks,
	useMessages,
	usePopup,
	useSheet,
	useThing,
	useThings,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import type { CSSProperties } from "react";
import styles from "./captains.module.css";
import { CaptainChat } from "./composer.tsx";
import { CrewKind, LIMIT_MAX } from "./contract.ts";
import { FacePicker } from "./face-picker.tsx";
import { DRAWN_FACES, faceUrl } from "./faces.ts";
import { messages } from "./messages.ts";
import { useCaptain, workingIn } from "./on-page.ts";

export function CaptainScreen({ workspace }: WorkspaceViewProps) {
	const { t } = useMessages(messages);
	const captain = useCaptain(workspace);
	const crew = useCrewThing(workspace);
	if (captain === undefined) return null;
	const working = workingIn(captain.crew);
	return (
		<div className={styles.screen} data-captain-screen={workspace}>
			<header className={styles.strip}>
				<HeaderFace crew={crew} face={captain.face} />
				<div className={styles.title}>
					<Heading level={2} size={6}>
						{captain.name}
					</Heading>
					<Text className={styles.about}>
						{[captain.about, working === 0 ? "" : t("working", working)]
							.filter((words) => words !== "")
							.join(" · ")}
					</Text>
				</div>
				<CrewLimit crew={crew} />
				<Documents captain={workspace} />
			</header>
			{captain.session === null ? (
				<Text>{t("starting")}</Text>
			) : captain.chat === undefined ? (
				<Text>{t("noChat")}</Text>
			) : (
				<div className={styles.chat} style={{ "--captain-face": `url("${captain.face}")` } as CSSProperties}>
					<CaptainChat value={captain}>
						<SessionFrame session={captain.session} />
					</CaptainChat>
				</div>
			)}
		</div>
	);
}

const READ = ["limit"] as const;

/** The hold on captain `captain`'s crew thing, its limit read; `undefined` until it is there. */
function useCrewThing(captain: WorkspaceId) {
	const things = useThings(captain, { kind: CrewKind, from: "here" });
	const crew = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, captain, crew === undefined ? undefined : idOf(CrewKind, crew), READ);
	return hold.kind === "ready" ? hold.held : undefined;
}

type HeldCrew = { readonly crew: ReturnType<typeof useCrewThing> };

/** The captain's face; for a person who may change it, a press opens the faces. */
function HeaderFace({ crew, face }: HeldCrew & { readonly face: string }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(crew);
	const edit = crew?.can.edit;
	const picture = <img alt="" className={styles.face} src={face} />;
	if (edit === undefined) return picture;
	return (
		<>
			<button
				aria-label={t("changeFace")}
				className={styles.pick}
				data-captain-face=""
				onClick={() => sheet.open("face")}
				type="button"
			>
				{picture}
			</button>
			{sheet.isOpen("face") ? (
				<SheetFrame onClose={sheet.close} title={t("changeFace")}>
					<FacePicker
						disabled={action.pending}
						onPick={(picked) => void action.run((ctx) => edit.setFace({ face: picked }, ctx))}
						value={
							face.startsWith("data:image/svg")
								? (DRAWN_FACES.find((one) => faceUrl(one, "") === face) ?? "")
								: face
						}
					/>
					<ErrorLine text={action.error} />
				</SheetFrame>
			) : null}
		</>
	);
}

const LIMITS = Array.from({ length: LIMIT_MAX }, (_, index) => ({ value: index + 1, label: String(index + 1) }));

/** How many of the crew may work at once, for a person who may change it. */
function CrewLimit({ crew }: HeldCrew) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const action = useAction(crew);
	const edit = crew?.can.edit;
	if (crew === undefined || edit === undefined) return null;
	const { limit } = crew.data;
	return (
		<>
			<Dropdown.Root<number>
				items={LIMITS}
				onOpenChange={popup.onOpenChange}
				onValueChange={(next) => {
					if (next !== null && next !== limit) void action.run((ctx) => edit.setLimit({ limit: next }, ctx));
				}}
				open={popup.open}
				readOnly={action.pending}
				value={limit}
			>
				<Dropdown.Trigger data-captain-limit={limit} density="compact" variant="ghost">
					<Dropdown.Prefix>{t("crewLimit")}</Dropdown.Prefix>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner align="end">
						<Dropdown.Popup>
							<Dropdown.List>
								{LIMITS.map(({ value, label }) => (
									<Dropdown.Item data-captain-limit-item={value} key={value} value={value}>
										<Dropdown.ItemText>{label}</Dropdown.ItemText>
										<Dropdown.ItemIndicator />
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Links to the documents in the captain's place, by name: its plan, its rules, and any other left there. */
function Documents({ captain }: { readonly captain: WorkspaceId }) {
	const links = useLinks();
	const things = useThings(captain, { kind: DocumentKind, from: "here" });
	if (things.kind !== "ready") return null;
	return [...things.rows]
		.sort(compareNames)
		.map(({ thing, name }: { readonly thing: ThingId; readonly name: string }) => (
			<ButtonLink
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "thing", workspace: captain, thing })}
				key={thing}
			>
				{name}
			</ButtonLink>
		));
}
