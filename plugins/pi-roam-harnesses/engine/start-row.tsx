// The start screen's choice of who works: Pi or a harness, each with its logo, in a row right under the message box.
//
// The row stands in a composer part of ours (`StartSlot`), but only the model picker is given the new session's model to
// change. So Pi's picker is wrapped (`pickers`), drawn as it is, and the row is drawn from there into the slot. Where a
// harness works, its own agent is the choice and Pi's models are out of place: the picker is gone until Pi is chosen.
// Another plugin's picker in this one's place would leave the slot empty and the harnesses among the models.

import { Button, Text } from "@earendil-works/elanor-react";
import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { Components, componentOf, PiMark, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import {
	ModelCommands,
	type ModelCommandsProps,
	ModelPicker,
	type ModelPickerProps,
} from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HarnessLogo } from "../harness-footer.tsx";
import { HARNESS_IDS, HARNESSES, type HarnessId } from "../harnesses.ts";
import { messages } from "../messages.ts";
import { harnessesPlugin } from "../plugin.ts";
import type { MachineHarnesses, Readiness } from "./here.ts";
import { choiceOf, harnessOf, piChoice, useHere, useProvider, withoutHarnesses } from "./on-page.ts";
import styles from "./page.module.css";

const SLOT = "data-harness-start-slot";

/** Where the row stands: under the message box of a start screen; nothing in a session. */
export function StartSlot({ where }: ComposerButtonProps) {
	return where.session === undefined ? <div className={styles.slot} {...{ [SLOT]: "" }} /> : null;
}

type Entries = ReturnType<typeof componentOf>[];

/** Contributes the wrappers of Pi's model picker and model commands, once those are there. */
export function pickers(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, harnessesPlugin.id("pickers"), (self) => {
		const components = self.registry(Components);
		const wrappers = self.writable<Entries>([]);
		self.contribute(Components, wrappers);
		const wrap = (now: typeof components.value) => {
			if (wrappers.value.length > 0) return;
			// Casts: a token's own entry takes the token's props.
			const Picker = now.get(ModelPicker.name)?.value.component as ComponentType<ModelPickerProps> | undefined;
			const Commands = now.get(ModelCommands.name)?.value.component as ComponentType<ModelCommandsProps> | undefined;
			if (Picker === undefined || Commands === undefined) return;
			wrappers.set([
				componentOf(ModelPicker, pickerOver(Picker), { replaces: true }),
				componentOf(ModelCommands, commandsOver(Commands), { replaces: true }),
			]);
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap(now.value);
		});
		self.onLive(async () => wrap(components.value));
	});
}

type OverComposer = ModelPickerProps & {
	readonly onChange: NonNullable<ModelPickerProps["onChange"]>;
	readonly addProvidersAt: NonNullable<ModelPickerProps["addProvidersAt"]>;
};

function pickerOver(BuiltIn: ComponentType<ModelPickerProps>) {
	return function PickerWithoutHarnesses(props: ModelPickerProps) {
		const { variant, onChange, addProvidersAt } = props;
		// A form's picker (session defaults, a project) keeps them all: a person chooses there for later.
		return variant === "ghost" && onChange !== undefined && addProvidersAt !== undefined ? (
			<InComposer {...props} addProvidersAt={addProvidersAt} onChange={onChange} />
		) : (
			<BuiltIn {...props} />
		);
	};
	function InComposer(props: OverComposer) {
		const { models, value, onChange, addProvidersAt } = props;
		const provider = useProvider(addProvidersAt);
		const others = useMemo(
			() => (models === undefined || provider === undefined ? undefined : withoutHarnesses(models, provider)),
			[models, provider],
		);
		const harness = harnessOf(value, provider);
		const place = useRef<HTMLSpanElement>(null);
		const [slot, setSlot] = useState<Element | null>(null);
		useLayoutEffect(() => setSlot(slotOf(place.current)), []);
		const isOffered = models?.some((row) => row.provider === provider && row.models.length > 0) === true;
		return (
			<>
				<span hidden ref={place} />
				{slot !== null && provider != null && isOffered
					? createPortal(
							<StartRow
								harness={harness}
								models={models}
								onChange={onChange}
								provider={provider}
								value={value}
								workspace={addProvidersAt}
							/>,
							slot,
						)
					: null}
				{harness === undefined ? <BuiltIn {...props} models={others} /> : null}
			</>
		);
	}
}

/** The slot of the composer `element` stands in. */
function slotOf(element: Element | null): Element | null {
	for (let around = element?.parentElement; around != null; around = around.parentElement) {
		const slot = around.querySelector(`[${SLOT}]`);
		if (slot !== null) return slot;
		// A start screen or a session is a composer's outermost bound.
		if (around.matches("[data-coding-start-composer]")) return null;
	}
	return null;
}

/** Change model… offers Pi's models: a harness is chosen where what that does is said. */
function commandsOver(BuiltIn: ComponentType<ModelCommandsProps>) {
	return function CommandsWithoutHarnesses(props: ModelCommandsProps) {
		const { models, value } = props;
		// The commands aren't told their place; the harnesses' rows are known by their models.
		const provider = models?.find((row) =>
			row.models.some(({ model }) => HARNESSES[model as string as HarnessId]),
		)?.provider;
		const others = useMemo(
			() => (models === undefined ? undefined : withoutHarnesses(models, provider)),
			[models, provider],
		);
		return harnessOf(value, provider) === undefined ? <BuiltIn {...props} models={others} /> : null;
	};
}

function StartRow({
	workspace,
	provider,
	models,
	value,
	harness,
	onChange,
}: {
	readonly workspace: OverComposer["addProvidersAt"];
	readonly provider: ProviderId;
	readonly models: ModelPickerProps["models"];
	readonly value: ModelChoice | null;
	readonly harness: HarnessId | undefined;
	readonly onChange: (choice: ModelChoice) => void;
}) {
	const { t } = useMessages(messages);
	const nearest = useNearestDefaults(workspace);
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const devices = useThings(workspace, { kind: ThisDevice });
	const { machines, isAsking, again } = useHere(workspace);
	// Pi's model as it was before a harness was picked.
	const [before, setBefore] = useState<ModelChoice>();
	const location = defaults?.location;
	const usual =
		location?.kind === "folder"
			? location.location.machine
			: location?.kind === "scratch"
				? location.machine
				: devices.kind === "ready"
					? (devices.rows[0]?.thing as MachineId | undefined)
					: undefined;
	const pick = (to: HarnessId | undefined) => {
		if (to === harness) return;
		if (harness === undefined && value !== null) setBefore(value);
		const next = to === undefined ? piChoice(models, provider, before, defaults?.model) : choiceOf(provider, to);
		if (next !== null) onChange(next);
	};
	const isThere = (id: HarnessId) => {
		const is = readinessOn(machines, usual, id);
		return is === undefined || is === "ready";
	};
	return (
		<div className={styles.start} data-harness-start="">
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset has a look and a legend of its own. */}
			<div aria-label={t("whoWorks")} className={styles.choices} role="group">
				{[undefined, ...HARNESS_IDS].map((id) => (
					<button
						aria-pressed={id === harness}
						className={styles.choice}
						data-harness-choice={id ?? "pi"}
						data-missing={id === undefined || isThere(id) ? undefined : ""}
						key={id ?? "pi"}
						onClick={() => pick(id)}
						type="button"
					>
						{id === undefined ? <PiMark size={16} /> : <HarnessLogo harness={id} />}
						{id === undefined ? "Pi" : HARNESSES[id].title}
					</button>
				))}
			</div>
			{harness === undefined ? null : (
				<Says again={again} harness={harness} isAsking={isAsking} machines={machines} usual={usual} />
			)}
		</div>
	);
}

const readinessOn = (
	machines: readonly MachineHarnesses[] | undefined,
	machine: MachineId | undefined,
	harness: HarnessId,
): Readiness | undefined =>
	machines?.find((one) => one.machine === machine)?.harnesses.find((one) => one.harness === harness)?.is;

/**
 * What to know of the harness picked. A plugin isn't told which machine the person picked on this screen, so one that
 * lacks the harness is named, whichever it is; the usual one comes with what to do.
 */
function Says({
	harness,
	machines,
	usual,
	isAsking,
	again,
}: {
	readonly harness: HarnessId;
	readonly machines: readonly MachineHarnesses[] | undefined;
	readonly usual: MachineId | undefined;
	readonly isAsking: boolean;
	readonly again: () => void;
}) {
	const { t } = useMessages(messages);
	const { title, login, unasked } = HARNESSES[harness];
	const is = readinessOn(machines, usual, harness);
	const name = machines?.find(({ machine }) => machine === usual)?.name ?? "";
	const elsewhere = (machines ?? [])
		.filter(
			({ machine }) => machine !== usual && !["ready", undefined].includes(readinessOn(machines, machine, harness)),
		)
		.map((one) => one.name);
	const isLacking = is === "missing" || is === "signedOut";
	return (
		<div aria-live="polite" className={styles.says} data-harness-says={is ?? ""}>
			<Text className={styles.note} render={<p />}>
				{is === "missing"
					? t("notInstalled", title, name, t("install", harness))
					: is === "signedOut"
						? t("notSignedIn", title, name, login)
						: t(unasked === "files" ? "startsUnasked" : "startsAsking", title)}
			</Text>
			{elsewhere.length > 0 && (
				<Text className={styles.note} render={<p />}>
					{t("notReadyOn", title, elsewhere.join(", "))}
				</Text>
			)}
			{(isLacking || elsewhere.length > 0) && (
				<Button density="compact" hierarchy="tertiary" onClick={again} pending={isAsking}>
					{t("lookAgain")}
				</Button>
			)}
		</div>
	);
}
