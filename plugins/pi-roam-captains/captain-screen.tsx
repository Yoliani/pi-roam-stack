// A captain's own screen: its chat, the coding app's whole session frame, under its face, name and line, its crew at
// work and its documents.

import { ButtonLink, Heading, Text } from "@earendil-works/elanor-react";
import { compareNames, idOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useLinks,
	useMessages,
	useSheet,
	useThing,
	useThings,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import type { CSSProperties } from "react";
import styles from "./captains.module.css";
import { CaptainChat } from "./composer.tsx";
import { CrewKind } from "./contract.ts";
import { FacePicker } from "./face-picker.tsx";
import { DRAWN_FACES, faceUrl } from "./faces.ts";
import { messages } from "./messages.ts";
import { useCaptain, workingIn } from "./on-page.ts";

export function CaptainScreen({ workspace }: WorkspaceViewProps) {
	const { t } = useMessages(messages);
	const captain = useCaptain(workspace);
	if (captain === undefined) return null;
	const working = workingIn(captain.crew);
	return (
		<div className={styles.screen} data-captain-screen={workspace}>
			<header className={styles.strip}>
				<HeaderFace captain={workspace} face={captain.face} />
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

const NO_READ = [] as const;

/** The captain's face; for a person who may change it, a press opens the faces. */
function HeaderFace({ captain, face }: { readonly captain: WorkspaceId; readonly face: string }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const things = useThings(captain, { kind: CrewKind, from: "here" });
	const crew = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, captain, crew === undefined ? undefined : idOf(CrewKind, crew), NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const edit = held?.can.edit;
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
