// Tags on the page: captains in the composer's `@` list, what a captain says in a chat it was tagged in, with its face,
// and in the captain's own chat who tagged it where.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Mention } from "@earendil-works/elanor-react";
import { collect, type FacetSelf, idOf, PI_WORKSPACE, RolePlaces, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	ErrorLine,
	SmartToyIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import {
	type ChipProps,
	type MentionTypeEntry,
	type MentionTypePage,
	MentionTypes,
	type SourceProps,
} from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useEffect, useState } from "react";
import styles from "./captains.module.css";
import { Captain, CrewKind } from "./contract.ts";
import { faceUrl } from "./faces.ts";
import { messages } from "./messages.ts";
import { useCaptain } from "./on-page.ts";
import { CaptainMention, CaptainPost, FromChat, TagNote } from "./tag.ts";

type Subject = { captain: WorkspaceId };

const CAPTAINS = { under: PI_WORKSPACE, kind: Captain.name, containers: false, makes: "", activity: false };
const LIST = ["list"] as const;

const faces = new Map<WorkspaceId, ComponentType>();

/** Captain `captain`'s face as an icon: one component for each, so the list keeps it while it is typed in. */
function faceOf(captain: WorkspaceId): ComponentType {
	const known = faces.get(captain);
	if (known !== undefined) return known;
	const Face = () => {
		const now = useCaptain(captain);
		return now === undefined ? <SmartToyIcon /> : <img alt="" className={styles.listFace} src={now.face} />;
	};
	faces.set(captain, Face);
	return Face;
}

/** The captains whose chat the person may write in, by their role; whether they may tag one is the server's to say. */
function Source({ query, base, report }: SourceProps<Subject>) {
	const hold = useHeld(RolePlaces, CAPTAINS, LIST);
	const rows = hold.kind === "ready" ? hold.held.data.list.rows : undefined;
	const loading = hold.kind === "loading";
	useEffect(() => {
		const items = (base ? (rows ?? []) : []).flatMap(({ workspace: captain, name, role }) => {
			const score = rankLabel(query, name);
			if (score <= 0 || role === "viewer") return [];
			return [{ key: captain, subject: { captain }, label: name, icon: faceOf(captain), score }];
		});
		items.sort((a, b) => b.score - a.score);
		report({ query, items: items.slice(0, 20), done: !base || !loading });
	}, [base, rows, loading, query, report]);
	return null;
}

const Chip = ({ label, WithTooltip }: ChipProps<Subject>) => (
	<WithTooltip
		render={<Mention data-chip-kind="mention" data-mention-type={CaptainMention.name} />}
		tooltip={`${label} · ${useMessages(messages).t("captain")}`}
	>
		{`@${label}`}
	</WithTooltip>
);

/** A captain's answer: the transcript says its name above. A picture in it is a link: the page loads nothing it names. */
function Post({
	captain,
	face,
	text,
}: {
	readonly captain: WorkspaceId;
	readonly face: string;
	readonly text: string;
}) {
	return (
		<div className={styles.post} data-captain-post={captain}>
			<img alt="" className={styles.face} src={faceUrl(face, captain)} />
			<div className={styles.postText}>
				<Markdown breaks components={imageLinks} text={text} />
			</div>
		</div>
	);
}

/** Puts all of it on the page. */
export function tagsOnPage(self: FacetSelf): void {
	const page: MentionTypePage<Subject> = {
		title: messages.message("captains"),
		icon: SmartToyIcon,
		source: Source,
		chip: Chip,
		open: ({ captain }) => ({ kind: "target", target: { kind: "workspace", workspace: captain } }),
		describe: () => messages.message("captain"),
	};
	// Among people and agents, where one looks for somebody to ask. Cast: the registry keeps every type erased.
	collect(self, MentionTypes, [{ type: CaptainMention, page, group: "people" } as unknown as MentionTypeEntry]);
	entryRenderer(self, CaptainPost, ({ entry }) => <Post {...entry.data} />);
	entryRenderer(self, TagNote, function Note({ entry }) {
		const { captain, name, why } = entry.data;
		return (
			<p className={styles.tagNote} data-captain-tag-note={why} data-captain-tagged={captain}>
				{useMessages(messages).t("tagNote", name, why)}
			</p>
		);
	});
	entryRenderer(self, FromChat, function Tagged({ entry }) {
		const { t } = useMessages(messages);
		const links = useLinks();
		const { chat, name, who, said } = entry.data;
		return (
			<div data-captain-from-chat={chat}>
				<a href={links.href({ kind: "workspace", workspace: chat })}>{t("taggedIn", who, name)}</a>
				<p className={styles.tagSaid}>{said}</p>
			</div>
		);
	});
}

/** A rule the captain wrote, in its exact words, and for who may edit it the way to take it back. */
export function LearnedLine({ captain, rule, crew }: { captain: WorkspaceId; rule: string; crew: boolean }) {
	const { t } = useMessages(messages);
	const things = useThings(captain, { kind: CrewKind, from: "here" });
	const row = things.kind === "ready" ? things.rows[0] : undefined;
	const hold = useThing(CrewKind, captain, row === undefined ? undefined : idOf(CrewKind, row), []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const edit = held?.can.edit;
	const { overlap, pending, error } = useAction(held);
	const [stands, setStands] = useState(false);
	const [changed, setChanged] = useState(false);
	const has = edit?.hasRule;
	useEffect(() => {
		let current = true;
		if (has !== undefined)
			void overlap((ctx) => has({ rule, crew }, ctx)).then((reply) => {
				if (current && reply.kind === "done") setStands(reply.value);
			});
		return () => {
			current = false;
		};
	}, [overlap, has, rule, crew]);
	const takeBack = () =>
		void overlap((ctx) => edit!.unlearn({ rule, crew }, ctx)).then((reply) => {
			if (reply.kind !== "done") return;
			setStands(false);
			setChanged(!reply.value);
		});
	return (
		<div className={styles.learned} data-captain-learned={crew ? "crew" : "own"}>
			<span>{t("learned", rule, crew)}</span>
			{edit !== undefined && stands ? (
				<Button density="compact" disabled={pending} hierarchy="tertiary" onClick={takeBack}>
					{t("ruleTakeBack")}
				</Button>
			) : null}
			{changed ? <span>{t("ruleChanged")}</span> : null}
			<ErrorLine text={error} />
		</div>
	);
}

/** Who took a rule back. */
export function TakenBackLine({ who, rule }: { readonly who: string; readonly rule: string }) {
	return (
		<p className={styles.tagNote} data-captain-taken-back="">
			{useMessages(messages).t("ruleTakenBack", who, rule)}
		</p>
	);
}

/** A captain's quiet turn, in its own chat: one line, as nobody wrote it. */
export function QuietLine() {
	return (
		<p className={styles.tagNote} data-captain-quiet="">
			{useMessages(messages).t("quietTurn")}
		</p>
	);
}
