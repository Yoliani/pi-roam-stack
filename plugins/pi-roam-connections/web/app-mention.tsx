// Connected services in the composer's `@` list, in a group of their own below people, captains and guests: each with its
// logo, its account and whose it is. Only what works in this chat is listed.
import { Mention } from "@earendil-works/elanor-react";
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import {
	type ChipProps,
	mentionType,
	type SourceItem,
	type SourceProps,
} from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useEffectEvent } from "react";
import { type App, AppMention } from "../app-mention.ts";
import { CONNECTABLE, isOf, isSignedOut } from "../connectable.ts";
import { type Connection, type ConnectionsId, ConnectionsKind, Mine, OwnChat } from "../contract.ts";
import { messages } from "../messages.ts";
import { CableIcon } from "./cable-icon.tsx";
import { iconOf } from "./commands.tsx";
import { useServiceWords } from "./parts.tsx";

/** The lowest score that counts: letters merely in order are no match. */
const MATCH = 50;
/** So much of a name has to be typed before a service that isn't connected shows: `@x` is hardly ever X. */
const NEEDS = 3;
const ROWS = 20;

export function Source({ base, purpose, query, report, where }: SourceProps<App>) {
	const { t } = useMessages(messages);
	const words = useServiceWords();
	const chat = useHeld(OwnChat, where.session ? { session: where.session } : undefined, ["own"]);
	// The nearest list of the place's shared accounts applies alone, as for the agents.
	const lists = useThings(where.workspace, { kind: ConnectionsKind });
	const rows = lists.kind === "ready" ? lists.rows : [];
	const nearest = rows.findLast(({ hidden }) => !hidden)?.thing as ConnectionsId | undefined;
	const place = useHeld(
		ConnectionsKind.contract,
		nearest ? { workspace: where.workspace, thing: nearest } : undefined,
		["connections"],
	);
	/** Before a chat is there nobody knows yet who will be in it: the agent is told when it doesn't work. */
	const alone = where.session === undefined || (chat.kind === "ready" && chat.held.data.own);
	const mine = useHeld(Mine, alone ? {} : undefined, ["connections"]);
	const here: readonly Connection[] = [
		...(alone && mine.kind === "ready" ? mine.held.data.connections : []),
		...(place.kind === "ready" ? place.held.data.connections : []),
	];
	const typed = query.trim();
	const items = (): SourceItem<App>[] => {
		const found = here.flatMap((one): SourceItem<App>[] => {
			if (one.status === "unclaimed" || (one.status === "off" && !isSignedOut(one))) return [];
			const { title } = words(one.service, one.added);
			const several = here.filter(({ service }) => service === one.service).length > 1;
			const named = one.name !== "" && one.name !== title;
			const label = several && named ? `${title} ${one.name}` : title;
			const score = Math.max(
				rankLabel(typed, title),
				rankLabel(typed, label),
				named ? rankLabel(typed, one.name) : 0,
			);
			if (typed !== "" && score < MATCH) return [];
			return [
				{
					key: one.account,
					subject: { service: title, account: one.account },
					label,
					hint: [
						...(named && !several ? [one.name] : []),
						t(one.owner === "" ? "withTeam" : "onlyYou"),
						...(isSignedOut(one) ? [t("lapsed")] : []),
					].join(" · "),
					icon: iconOf(one.service, one.added?.url),
					score,
				},
			];
		});
		if (typed.length < NEEDS) return found;
		const fresh = CONNECTABLE.filter((service) => !here.some((one) => isOf(service, one))).flatMap(
			(service): SourceItem<App>[] => {
				const score = rankLabel(typed, service.name);
				if (score < MATCH) return [];
				return [
					{
						key: service.name,
						subject: { service: service.name },
						label: service.name,
						hint: t("off"),
						icon: iconOf(service.service ?? "", service.url ?? service.site),
						// After those that are connected.
						score: score / 2,
					},
				];
			},
		);
		return [...found, ...fresh];
	};
	const loading =
		(alone && mine.kind === "loading") ||
		lists.kind === "loading" ||
		(nearest !== undefined && place.kind === "loading") ||
		(where.session !== undefined && chat.kind === "loading");
	const found = {
		query,
		items:
			base && purpose === "insert"
				? items()
						.sort((a, b) => b.score - a.score)
						.slice(0, ROWS)
				: [],
		done: !base || !loading,
	};
	const tell = useEffectEvent(() => report(found));
	/** What it found, as text: each render makes the list anew, and only another one is told. */
	const now = JSON.stringify(found);
	// biome-ignore lint/correctness/useExhaustiveDependencies: see `now`
	useEffect(() => tell(), [now, report]);
	return null;
}

function Chip({ label, outcome, WithTooltip }: ChipProps<App>) {
	const { t } = useMessages(messages);
	const said = outcome === "unavailable" ? t("appNotHere") : t("appChip");
	return (
		<WithTooltip
			render={<Mention data-chip-kind="mention" data-mention-type={AppMention.name} />}
			tooltip={`${label} · ${said}`}
		>
			{`@${label}`}
		</WithTooltip>
	);
}

export function appsOnPage(self: FacetSelf): void {
	mentionType(self, AppMention, {
		title: messages.message("pageTitle"),
		icon: CableIcon,
		source: Source,
		chip: Chip,
		describe: () => messages.message("appChip"),
	});
}
