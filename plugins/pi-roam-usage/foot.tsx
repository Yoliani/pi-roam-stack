// The ring's place: the foot of the coding app's sidebar, at its start (the top of the collapsed one), with Inbox and
// Settings at the other end; in a phone's drawer too. The foot is Pi's (or another plugin's): it is read from the page's
// registry first, and only once it is there is this one contributed around it. It has no slot of its own, so the ring
// gets an element in its row.
//
// While no foot has the ring (a page without the sidebar, a foot of another kind, or one that wins over this), the title
// bar's button is the way in (`useFootShown`).

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { type RailFootFrame, type RailFootModel, RailFootView } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usagePlugin } from "./plugin.ts";
import styles from "./usage.module.css";

type FootProps = { readonly model: RailFootModel };

/** Contributes the foot with `Ring` in it, once the one it wraps is known. */
export function ringInFoot(
	host: FacetHost<PiRoamPrincipal>,
	Ring: ComponentType<{ readonly frame: RailFootFrame }>,
): void {
	contribute(host, usagePlugin.id("foot"), (self) => {
		const components = self.registry(Components);
		const own = self.writable<ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, own);
		const wrap = (now: typeof components.value) => {
			if (own.value.length > 0) return;
			// Cast: the token's own entry takes the token's props.
			const Foot = now.get(RailFootView.name)?.value.component as ComponentType<FootProps> | undefined;
			if (Foot !== undefined) own.set([componentOf(RailFootView, around(Foot, Ring), { replaces: true })]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

/** The foot's own controls: the first of these there is names the row the ring goes first in. */
const NEXT = ["[data-coding-inbox-entry]", "[data-coding-things-switch]", "[data-coding-pi-settings]"];

export function around(Foot: ComponentType<FootProps>, Ring: ComponentType<{ readonly frame: RailFootFrame }>) {
	return function UsageFoot({ model }: FootProps) {
		const [slot] = useState(() => {
			const element = document.createElement("span");
			element.className = styles.slot as string;
			return element;
		});
		const [root, setRoot] = useState<HTMLElement | null>(null);
		const [placed, setPlaced] = useState(false);
		// Each time: the foot draws its controls anew as the sidebar collapses, and Inbox may come later.
		useLayoutEffect(() => {
			const next = NEXT.map((name) => root?.querySelector(name)).find((element) => element != null);
			const row = next?.parentElement;
			if (row != null && row.firstChild !== slot) row.prepend(slot);
			setPlaced(row != null);
		});
		useLayoutEffect(() => {
			if (!placed) return;
			tell(1);
			return () => {
				tell(-1);
				slot.remove();
			};
		}, [placed, slot]);
		return (
			<div className={styles.foot} ref={setRoot}>
				<Foot model={model} />
				{placed ? createPortal(<Ring frame={model.frame} />, slot) : null}
			</div>
		);
	};
}

/** How many feet have the ring now. */
let feet = 0;
const watchers = new Set<() => void>();
function tell(change: number): void {
	feet += change;
	for (const watcher of [...watchers]) watcher();
}
const watch = (watcher: () => void) => {
	watchers.add(watcher);
	return () => watchers.delete(watcher);
};

/** Whether the ring stands in a foot on the page. */
export const useFootShown = (): boolean => useSyncExternalStore(watch, () => feet > 0);
