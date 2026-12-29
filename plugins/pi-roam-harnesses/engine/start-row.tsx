// The start screen's choice of who works: Pi or a harness, each with its logo, in a row right under the message box.
//
// The row stands in a composer part of ours (`StartSlot`), but only the model picker is given the new session's model to
// change. So the picker that shows is wrapped (`pickers`), drawn as it is, and the row is drawn from there into the slot. Where a
// harness works, its own agent is the choice and Pi's models are out of place: the picker is gone until Pi is chosen.
// Where another plugin's picker comes before ours in Pi's order (its folder's name), the slot stays empty and the
// harnesses stand among its models.

import { Button, Text } from "@earendil-works/elanor-react";
import {
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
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
import { SubagentsBar } from "@earendil-works/pi-roam/v1/web/subagents";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HarnessLogo } from "../harness-footer.tsx";
import { HARNESS_IDS, HARNESSES, type HarnessId } from "../harnesses.ts";
import { messages } from "../messages.ts";
import { harnessesPlugin } from "../plugin.ts";
import { atSpeed, harnessIn, ownModelIn, speedIn } from "./contract.ts";
import type { MachineHarnesses, Readiness } from "./here.ts";
import type { MachineList } from "./listed.ts";
import {
	choiceOf,
	harnessOf,
	onlyOf,
	piChoice,
	picked,
	speedsOf,
	useHere,
	useLists,
	useProvider,
	withoutHarnesses,
	withoutSpeeds,
} from "./on-page.ts";
import { withOwn } from "./own-pill.tsx";
import styles from "./page.module.css";
import { NewLevel } from "./permission.tsx";
import { SpeedPicker } from "./speed.tsx";

const SLOT = "data-harness-start-slot";
const LISTS = ["lists"] as const;
const DETAILS = ["details", "old"] as const;

/** Where the row stands: under the message box of a start screen; nothing in a session. */
export function StartSlot({ where }: ComposerButtonProps) {
	return where.session === undefined ? <div className={styles.slot} {...{ [SLOT]: "" }} /> : null;
}

type Entries = ReturnType<typeof componentOf>[];

/**
 * Contributes the wrappers of the model picker and the model commands that would show without them: Pi's own, or those
 * of another plugin that replaces them too. Readers of the registry see only the one that wins, so whenever its value
 * changed by somebody else (a plugin came, went or was switched), ours are taken out, what stands there is read, and
 * they are put back over it, in one step that nobody sees. Pi still reports the two replacements in the console.
 * Two plugins that both did this would answer each other without end: no other one here does.
 */
export function pickers(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, harnessesPlugin.id("pickers"), (self) => {
		const components = self.registry(Components);
		const wrappers = self.writable<Entries>([]);
		self.contribute(Components, wrappers);
		// Kept while what they wrap stays: a new component would draw every picker anew.
		const pickerOf = once(pickerOver);
		const commandsOf = once(commandsOver);
		const barOf = once(withOwn);
		// The registry's value as we left it: the same object until some contribution changes.
		let left: typeof components.value | undefined;
		const wrap = () => {
			if (components.value === left) return;
			wrappers.set([]);
			const under = components.value;
			// Casts: a token's own entry takes the token's props.
			const Picker = under.get(ModelPicker.name)?.value.component as ComponentType<ModelPickerProps> | undefined;
			const Commands = under.get(ModelCommands.name)?.value.component as
				| ComponentType<ModelCommandsProps>
				| undefined;
			const Bar = under.get(SubagentsBar.name)?.value.component as
				| ComponentType<{ readonly session: SessionId }>
				| undefined;
			wrappers.set([
				...(Picker !== undefined && Commands !== undefined
					? [
							componentOf(ModelPicker, pickerOf(Picker), { replaces: true }),
							componentOf(ModelCommands, commandsOf(Commands), { replaces: true }),
						]
					: []),
				// The harnesses' own subagents beside Pi's summary of its own.
				...(Bar === undefined ? [] : [componentOf(SubagentsBar, barOf(Bar), { replaces: true })]),
			]);
			left = components.value;
		};
		self.on(components, (now) => {
			if (now.kind === "value") wrap();
		});
		self.onLive(async () => wrap());
	});
}

/** `make`, giving the same answer while it is asked for the same component. */
function once<P>(make: (over: ComponentType<P>) => ComponentType<P>) {
	let last: { readonly over: ComponentType<P>; readonly made: ComponentType<P> } | undefined;
	return (over: ComponentType<P>) => {
		if (last?.over !== over) last = { over, made: make(over) };
		return last.made;
	};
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
		const harness = harnessOf(value, provider);
		const pis = useMemo(
			() => (models === undefined || provider === undefined ? undefined : withoutHarnesses(models, provider)),
			[models, provider],
		);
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
				{harness === undefined || provider == null || value === null ? (
					<BuiltIn {...props} models={pis} />
				) : (
					<OwnModels {...props} harness={harness} isNew={slot !== null} provider={provider} value={value} />
				)}
			</>
		);
	}
	/** The harness's own model, its effort and its speed. */
	function OwnModels({
		harness,
		provider,
		isNew,
		...props
	}: OverComposer & {
		readonly harness: HarnessId;
		readonly provider: ProviderId;
		readonly isNew: boolean;
		readonly value: ModelChoice;
	}) {
		const { t } = useMessages(messages);
		const { models, value, onChange, addProvidersAt } = props;
		const itself = t("itsDefault");
		const known = useLists(addProvidersAt, provider, DETAILS);
		// Only New asks which machine has a model: a chat may work on any.
		const lists = useLists(addProvidersAt, isNew ? provider : undefined, LISTS);
		// The lists that got old are asked anew when somebody looks at them.
		useHere(addProvidersAt);
		const usual = useUsualMachine(addProvidersAt);
		const rows = useMemo(
			() => (models === undefined ? undefined : onlyOf(models, provider, harness, itself)),
			[models, provider, harness, itself],
		);
		const shown = useMemo(() => {
			if (rows === undefined) return undefined;
			const old = new Set(known?.old);
			const there = lists?.lists.find((one) => one.machine === usual && one.harness === harness)?.models;
			const has = there === undefined || there.length === 0 ? undefined : new Set(there);
			return withoutSpeeds(rows, value, (model) => {
				const own = ownModelIn(model);
				return own === "" || (!old.has(model) && has?.has(own) !== false);
			});
		}, [rows, value, known, lists, usual, harness]);
		// In a chat it stands before the models (`harness-button.tsx`), as only that part knows the chat.
		const level = isNew ? <NewLevel harness={harness} provider={provider} workspace={addProvidersAt} /> : null;
		if (rows === undefined || shown === undefined || !hasOwnModels(rows)) return level;
		const details = known?.details;
		const detailOf = (own: string) => details?.find((one) => one.harness === harness && one.model === own);
		const speeds = speedsOf(rows, value).map((one) => ({
			about: "",
			times: 0,
			...detailOf(ownModelIn(value.model))?.speeds.find(({ id }) => id === one.id),
			...one,
		}));
		return (
			<>
				{level}
				<BuiltIn
					{...props}
					addProvidersAt={undefined}
					models={shown.models}
					onChange={(next) => onChange(picked(value, next, detailOf(ownModelIn(next.model))?.first))}
					value={shown.value}
				/>
				<SpeedPicker
					harness={harness}
					onPick={(speed) => onChange({ ...value, model: atSpeed(value.model, speed) })}
					speeds={speeds}
					value={speedIn(value.model)}
				/>
			</>
		);
	}
}

/** Whether there is anything to choose for a harness: this Pi knows its models once it listed them, or worked here. */
const hasOwnModels = (rows: ModelPickerProps["models"]) => (rows ?? []).some((row) => row.models.length > 1);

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

/** Change model… offers Pi's models, or those of the harness at work: another is chosen where what that does is said. */
function commandsOver(BuiltIn: ComponentType<ModelCommandsProps>) {
	return function CommandsWithoutHarnesses(props: ModelCommandsProps) {
		const { t } = useMessages(messages);
		const { models, value, onChange } = props;
		// The commands aren't told their place; the harnesses' rows are known by their models.
		const provider = models?.find((row) => row.models.some(({ model }) => harnessIn(model) === model))?.provider;
		const harness = harnessOf(value, provider);
		const itself = t("itsDefault");
		const offered = useMemo(() => {
			if (models === undefined) return undefined;
			return harness === undefined ? withoutHarnesses(models, provider) : onlyOf(models, provider, harness, itself);
		}, [models, provider, harness, itself]);
		const shown = useMemo(
			() => (offered === undefined || value === null ? undefined : withoutSpeeds(offered, value)),
			[offered, value],
		);
		if (harness === undefined || value === null) return <BuiltIn {...props} models={offered} />;
		return shown !== undefined && hasOwnModels(offered) ? (
			<BuiltIn
				models={shown.models}
				onChange={(next) => onChange(picked(value, next, undefined))}
				value={shown.value}
			/>
		) : null;
	};
}

/** The machine sessions made at `workspace` usually work on: a plugin isn't told which one was picked on New. */
function useUsualMachine(workspace: WorkspaceId): MachineId | undefined {
	const nearest = useNearestDefaults(workspace);
	const devices = useThings(workspace, { kind: ThisDevice });
	const location = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	if (location?.kind === "folder") return location.location.machine;
	if (location?.kind === "scratch") return location.machine;
	return devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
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
	const usual = useUsualMachine(workspace);
	const lists = useLists(workspace, provider, LISTS);
	const { machines, isAsking, again } = useHere(workspace);
	// Pi's model as it was before a harness was picked.
	const [before, setBefore] = useState<ModelChoice>();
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
				<Says
					again={again}
					harness={harness}
					isAsking={isAsking}
					list={lists?.lists.find((one) => one.machine === usual && one.harness === harness)}
					machines={machines}
					usual={usual}
				/>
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
	list,
	isAsking,
	again,
}: {
	/** Its models on the usual machine; none: never listed there. */
	readonly list: MachineList | undefined;
	readonly harness: HarnessId;
	readonly machines: readonly MachineHarnesses[] | undefined;
	readonly usual: MachineId | undefined;
	readonly isAsking: boolean;
	readonly again: () => void;
}) {
	const { t } = useMessages(messages);
	const { title, login } = HARNESSES[harness];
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
						: t("startsHow", title)}
			</Text>
			{harness === "claude-code" && (
				<Text className={styles.note} render={<p />}>
					{t("remoteControl")}
				</Text>
			)}
			{list?.mayHoldMore === true && (
				<Text className={styles.note} data-harness-may-hold-more="" render={<p />}>
					{t("listMayHoldMore")}
				</Text>
			)}
			{elsewhere.length > 0 && (
				<Text className={styles.note} render={<p />}>
					{t("notReadyOn", title, elsewhere.join(", "))}
				</Text>
			)}
			{(isLacking || elsewhere.length > 0 || list !== undefined) && (
				<div className={styles.lists}>
					{isLacking || list === undefined ? null : (
						<Text className={styles.note} data-harness-list={list.is}>
							{list.is === "asking"
								? t("modelsAsked")
								: list.is === "failed"
									? t(list.models.length === 0 ? "modelsFailed" : "modelsKept", title, list.at)
									: list.at === 0
										? t("modelsTold")
										: t("modelsAt", list.at)}
						</Text>
					)}
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={again}
						pending={isAsking || list?.is === "asking"}
					>
						{t("lookAgain")}
					</Button>
				</div>
			)}
		</div>
	);
}
