// Guests in the composer's `@` list, each with the word that what is written goes to xAI.

import { Mention } from "@earendil-works/elanor-react";
import type { FacetSelf, ThingId } from "@earendil-works/pi-roam/v1";
import { GroupIcon, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ChipProps, mentionType, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect } from "react";
import { Callable, GuestMention } from "../contract.ts";
import { messages } from "../messages.ts";
import { Face } from "./face.tsx";

type Subject = { guest: ThingId };

function Source({ query, base, report }: SourceProps<Subject>) {
	const { t } = useMessages(messages);
	const hold = useHeld(Callable, {}, ["guests"]);
	const guests = hold.kind === "ready" ? hold.held.data.guests : undefined;
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;
	const loading = hold.kind === "loading";
	const { run } = useAction();
	// Each time the list opens: somebody may have been given access since.
	useEffect(() => {
		if (base && plain !== undefined) void run((ctx) => plain.look({}, ctx));
	}, [base, plain, run]);
	useEffect(() => {
		const typed = query.toLowerCase();
		const found = base ? (guests ?? []).filter(({ name }) => name.toLowerCase().startsWith(typed)) : [];
		report({
			query,
			done: !base || !loading,
			items: found.map(({ guest, name, about, face }) => ({
				key: guest,
				subject: { guest },
				label: name,
				hint: [about, t("goesOut")].filter((each) => each !== "").join(" · "),
				icon: () => <Face face={face} />,
				score: typed === name.toLowerCase() ? 100 : 80,
			})),
		});
	}, [base, guests, loading, query, report, t]);
	return null;
}

function Chip({ label, WithTooltip }: ChipProps<Subject>) {
	const { t } = useMessages(messages);
	const mention = <Mention data-chip-kind="mention" data-mention-type={GuestMention.name} />;
	return (
		<WithTooltip render={mention} tooltip={`${label} · ${t("goesOut")}`}>
			{`@${label}`}
		</WithTooltip>
	);
}

export const mentionGuests = (self: FacetSelf) =>
	mentionType(self, GuestMention, {
		title: messages.message("group"),
		icon: GroupIcon,
		source: Source,
		chip: Chip,
		describe: () => messages.message("aGuest"),
	});
