// A new session belongs to the Pi of the machine it works on. The app's own controls would make one here that works on
// another machine, which that machine's Pi then doesn't show; so where they choose a new session's location, a pick on
// another machine opens that Pi's start screen instead (`remote-panel.tsx`). This device's picks are the app's own. Their
// choice of a project offers the other machines' too (`other-projects.tsx`).
//
// The controls are the app's components, wrapped: their built-in implementations are read from the page's registry
// first, and only once all are there are the wrappers contributed in their place. Without them nothing changes.

import { contribute, type FacetHost, type PiRoamPrincipal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { LocationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { Components, componentOf, navigate, plugin, useThings } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup } from "@earendil-works/pi-roam/v1/web/commands";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import {
	LocationCommand,
	type LocationCommandProps,
	LocationPage,
	type LocationPageProps,
	LocationPicker,
	type LocationPickerProps,
} from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, createContext, use, useCallback, useEffect, useRef } from "react";
import { type GroupProps, groupOver } from "./other-projects.tsx";
import { machinesPlugin } from "./plugin.ts";
import { Elsewhere } from "./remote-host.tsx";
import { NO_PROJECT, RemotePlace, remoteRoute } from "./remote-route.ts";

/** Hears the other machine a new project's folder was picked on (none: no such form around). */
export const OtherMachine = createContext<((machine: MachineId) => void) | undefined>(undefined);

/**
 * Told where a new session will work and how to change it, for another plugin's controls on the start screen: this
 * plugin's `LocationCommand` takes the only place Pi has for that. It shows nothing unless another plugin implements it.
 */
const StartLocation = plugin("edgardo.machines").component<LocationCommandProps>("start-location");

type Folder = Extract<LocationChoice, { readonly kind: "folder" }>["location"]["folder"];
type Entries = ReturnType<typeof componentOf>[];

export function newSessionsElsewhere(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, machinesPlugin.id("new-elsewhere"), (self) => {
		const components = self.registry(Components);
		const wrappers = self.writable<Entries>([]);
		self.contribute(Components, wrappers);
		const wrap = (now: typeof components.value) => {
			if (wrappers.value.length > 0) return;
			const builtIn = <P,>(name: string) => now.get(name)?.value.component as ComponentType<P> | undefined;
			const Page = builtIn<LocationPageProps>(LocationPage.name);
			const Picker = builtIn<LocationPickerProps>(LocationPicker.name);
			const Command = builtIn<LocationCommandProps>(LocationCommand.name);
			const Group = builtIn<GroupProps>(CommandGroup.name);
			if (Page === undefined || Picker === undefined || Command === undefined || Group === undefined) return;
			wrappers.set([
				componentOf(LocationPage, pageOver(Page), { replaces: true }),
				componentOf(LocationPicker, pickerOver(Picker), { replaces: true }),
				componentOf(LocationCommand, commandOver(Command), { replaces: true }),
				componentOf(CommandGroup, groupOver(Group), { replaces: true }),
			]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

function pageOver(BuiltIn: ComponentType<LocationPageProps>) {
	return function NewSessionLocationPage(props: LocationPageProps) {
		return <BuiltIn {...props} onChange={useHereOnly(props.workspace, props.onChange)} />;
	};
}

function commandOver(BuiltIn: ComponentType<LocationCommandProps>) {
	return function NewSessionLocationCommand(props: LocationCommandProps) {
		return props.kind === "start" ? <Start {...props} /> : <BuiltIn {...props} />;
	};
	function Start(props: Extract<LocationCommandProps, { readonly kind: "start" }>) {
		const onChange = useHereOnly(props.workspace, props.onChange);
		useStartIn(props.workspace, props.onChange);
		return (
			<>
				<BuiltIn {...props} onChange={onChange} />
				<StartLocation {...props} onChange={onChange} />
			</>
		);
	}
}

/** Another Pi's start screen opened for a folder starts in it. */
function useStartIn(workspace: WorkspaceId, onChange: (choice: LocationChoice) => void) {
	const folder = use(Elsewhere)?.startIn;
	const machine = useThisDevice(workspace);
	const started = useRef(false);
	useEffect(() => {
		if (folder === undefined || machine === undefined || started.current) return;
		started.current = true;
		onChange({ kind: "folder", location: { machine, folder: folder as Folder } });
	}, [folder, machine, onChange]);
}

function pickerOver(BuiltIn: ComponentType<LocationPickerProps>) {
	return function NewSessionLocationPicker(props: LocationPickerProps) {
		const otherMachine = use(OtherMachine);
		const here = useThisDevice(props.workspace);
		if (props.takes !== "choice" && otherMachine !== undefined && props.onChange !== undefined) {
			const { onChange } = props;
			return (
				<BuiltIn
					{...props}
					onChange={(location) => {
						if (here === undefined || location.machine === here) onChange(location);
						// After the menu it was picked in has closed.
						else setTimeout(() => otherMachine(location.machine));
					}}
				/>
			);
		}
		// The start screen's alone: the others move a session, or say where a project or a backup is.
		return props.takes === "choice" && props.look === "phrase" && props.onChange !== undefined ? (
			<Phrase {...props} onChange={props.onChange} />
		) : (
			<BuiltIn {...props} />
		);
	};
	function Phrase({
		onChange,
		...props
	}: Extract<LocationPickerProps, { readonly takes: "choice" }> & {
		readonly onChange: (choice: LocationChoice) => void;
	}) {
		return <BuiltIn {...props} onChange={useHereOnly(props.workspace, onChange)} />;
	}
}

/** `onChange` for a pick on this device; one on another machine opens that machine's start screen, in its folder. */
function useHereOnly(workspace: WorkspaceId, onChange: (choice: LocationChoice) => void) {
	const here = useThisDevice(workspace);
	// In another Pi's own screens its choices are its own.
	const elsewhere = use(Elsewhere) !== undefined;
	const start = useStartElsewhere(workspace);
	return useCallback(
		(choice: LocationChoice) => {
			const machine = machineOf(choice);
			if (elsewhere || here === undefined || machine === here) onChange(choice);
			// After the menu the pick was made in has closed: it takes its own step in the page's history.
			else setTimeout(() => start(machine, choice.kind === "folder" ? choice.location.folder : undefined));
		},
		[elsewhere, here, onChange, start],
	);
}

export function machineOf(choice: LocationChoice): MachineId {
	return choice.kind === "folder" ? choice.location.machine : choice.machine;
}

/** This Pi's own machine as `workspace` sees it (`undefined` while loading). */
export function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	// Cast: a thing of the kind This device is a machine; the list types its ids as any thing's.
	return devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
}

/** Opens the start screen of another machine's own Pi, read through this Pi's `workspace`. */
export function useStartElsewhere(workspace: WorkspaceId) {
	const href = useModalRouteHref();
	return useCallback(
		(machine: MachineId, folder?: string) =>
			navigate(
				href(
					RemotePlace,
					remoteRoute.format({ kind: "project", root: workspace, machine, id: NO_PROJECT, folder }),
				),
			),
		[href, workspace],
	);
}
