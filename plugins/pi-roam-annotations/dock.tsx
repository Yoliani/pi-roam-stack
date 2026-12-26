// The place for the list: above everything that stands under the chat. Pi's area there is wrapped, not drawn again: its
// built-in component is read from the page's registry first, and only then is the wrapper put in its place. While
// another plugin draws that area, the list stands under the message box instead.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentProps, type ComponentType, createContext, useState } from "react";
import styles from "./annotations.module.css";
import { annotationsPlugin } from "./plugin.ts";

type DockProps = ComponentProps<typeof TranscriptDock>;

/** The element the list is drawn in; none outside a wrapped dock. */
export const ListPlace = createContext<HTMLElement | null>(null);

export function dock(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, annotationsPlugin.id("dock"), (self) => {
		const components = self.registry(Components);
		const wrapper = self.writable<ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, wrapper);
		const wrap = (now: typeof components.value) => {
			if (wrapper.value.length > 0) return;
			const BuiltIn = now.get(TranscriptDock.name)?.value.component as ComponentType<DockProps> | undefined;
			if (BuiltIn !== undefined) wrapper.set([componentOf(TranscriptDock, withList(BuiltIn), { replaces: true })]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

function withList(BuiltIn: ComponentType<DockProps>) {
	return function DockWithComments({ children }: DockProps) {
		const [place, setPlace] = useState<HTMLElement | null>(null);
		return (
			<BuiltIn>
				<div className={styles.place} ref={setPlace} />
				<ListPlace value={place}>{children}</ListPlace>
			</BuiltIn>
		);
	};
}
