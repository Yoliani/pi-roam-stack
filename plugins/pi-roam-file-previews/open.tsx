// A press on a card opens what a press on the file's chip opens: Pi's own quick look for a picture, else Pi's own file
// tab beside the chat. Both come from Pi's page of the file mention type, so nothing of them is drawn again here.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { useLinks, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type LookProps, MentionTypes } from "@earendil-works/pi-roam/v1/web/mentions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, type ReactNode, useState } from "react";
import { FILE_MENTION, type FileMention } from "./subject.ts";

/** `open`: opens a file from the card pressed; none where the page can't. `look`: to draw where `open` is used. */
export function useOpen(where: MentionWhere): {
	readonly open: ((file: FileMention, origin: Element) => void) | undefined;
	readonly look: ReactNode;
} {
	const page = useRegistry(MentionTypes)?.get(FILE_MENTION)?.value.page;
	const side = useSessionSide();
	const links = useLinks();
	const [looking, setLooking] = useState<{
		readonly key: number;
		readonly Look: ComponentType<LookProps<JsonValue>>;
		readonly props: Omit<LookProps<JsonValue>, "ended">;
	}>();
	if (page === undefined) return { open: undefined, look: null };
	const open = ({ subject, label }: FileMention, origin: Element) => {
		const value = { machine: subject.machine, path: subject.path };
		const to = page.open?.(value, label, where);
		const show =
			to === undefined
				? undefined
				: to.kind === "target"
					? () => links.open(to.target, to.to)
					: side === undefined
						? undefined
						: () => to.show(side);
		if (page.look?.shows(value, label) !== true) return show?.();
		const { component: Look } = page.look;
		setLooking((was) => ({
			key: (was?.key ?? 0) + 1,
			Look,
			props: { subject: value, label, where, origin, open: show },
		}));
	};
	return {
		open,
		look:
			looking === undefined ? null : (
				<looking.Look
					{...looking.props}
					ended={(how) => {
						setLooking((was) => (was?.key === looking.key ? undefined : was));
						// It can't be shown: Pi's file tab says why.
						if (how === "failed") looking.props.open?.();
					}}
					key={looking.key}
				/>
			),
	};
}
