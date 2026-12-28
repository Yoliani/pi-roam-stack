// An agent's card for a key, in the conversation and the Inbox alike. What it asks depends on what the owner has: a new
// value, a key kept to other places that could be used here too, or one that may not go to this session's machine yet.
// The value goes from the field to the owner's object and nowhere else: it isn't the request's draft or answer, which
// are stored. Saved first, answered then; when only the answer fails, only the answer is tried again.

import { Button, ButtonLink, Form, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, SessionId, Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	ErrorLine,
	type Held,
	OpenInNewIcon,
	type RequestFormProps,
	useAction,
	useHeld,
	useLocate,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useCallback, useEffect, useState } from "react";
import type { KeyRequest } from "./contract.ts";
import { messages } from "./messages.ts";
import { EVERYWHERE, type KeyRow, OwnKeys, type Scope, type Standing } from "./own.ts";
import { type Place, usePlaceLabel, usePlaces, useSaveWords, WhereField } from "./places.tsx";
import styles from "./secrets.module.css";
import { savable, ValueField } from "./value-field.tsx";

type Props = RequestFormProps<Static<typeof KeyRequest.input>, Static<typeof KeyRequest.answer>>;

export const NO_READ = [] as const;
export type HeldOwn = Held<typeof OwnKeys, typeof NO_READ>;

/** The request's line in the card, the Inbox row and the sheet. */
export function KeyRequestLine({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return t(input.replaces ? "askReplace" : "askSave", input.name);
}

export function KeyRequestForm(form: Props) {
	const { t } = useMessages(messages);
	const answering = form.canAnswer || form.refreshing;
	const hold = useHeld(OwnKeys, answering ? {} : undefined, NO_READ);
	if (form.status === "resolved")
		return (
			<Text className={styles.muted} data-secrets-done="">
				{t("askDone")}
			</Text>
		);
	// Nothing to type for anyone who can't answer, nor once it is settled; a reread keeps what was typed, hidden.
	if (!answering || hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <ErrorLine text={hold.kind === "failed" ? hold.error : t("askOwner")} />;
	return (
		<div data-secrets-request={form.input.name} hidden={form.refreshing} inert={form.refreshing || form.pending}>
			<Ask form={form} held={hold.held} />
		</div>
	);
}

/** What a request comes to, from what the owner has (`Standing`). */
type Asks =
	| { readonly kind: "value"; readonly replaces: KeyRow | null }
	| { readonly kind: "others" }
	| { readonly kind: "allow"; readonly row: KeyRow }
	| { readonly kind: "there" }
	| { readonly kind: "saved" };

function asksOf({ here, others }: Standing, replaces: boolean, machine: MachineId | undefined, another: boolean): Asks {
	if (here !== null && replaces) return { kind: "value", replaces: here };
	if (here !== null)
		return machine !== undefined && !here.machines.includes(machine)
			? { kind: "allow", row: here }
			: { kind: "there" };
	return others.length > 0 && !another ? { kind: "others" } : { kind: "value", replaces: null };
}

/**
 * Something that changes when what a card says of places may have: a place made, renamed, moved or gone, or `workspace`
 * (the session or place asked for) moved to another.
 */
export function usePlacesStamp(places: readonly Place[] | undefined, workspace: WorkspaceId): string {
	const located = useLocate({ kind: "workspace", workspace });
	const path = located.kind === "ready" ? located.path.map((each) => each.workspace) : [];
	return JSON.stringify([path, places?.map((each) => [each.workspace, each.label])]);
}

function Ask({ form, held }: { readonly form: Props; readonly held: HeldOwn }) {
	const { t } = useMessages(messages);
	const { name, replaces, machine } = form.input;
	const session = form.session ?? (form.workspace as unknown as SessionId);
	const { overlap, error: unread } = useAction(held);
	const action = useAction(held);
	const { places, error: unplaced } = usePlaces();
	const stamp = usePlacesStamp(places, session);
	const machineName = useMachineName(machine, session);
	const [standing, setStanding] = useState<Standing>();
	/** The owner enters another key, though one is kept elsewhere. */
	const [another, setAnother] = useState(false);
	const [saved, setSaved] = useState(false);
	const [taken, setTaken] = useState(false);
	const { plain } = held;
	const load = useCallback(async () => {
		const found = await overlap((ctx) => plain.standing({ name, session }, ctx));
		if (found.kind === "done") setStanding(found.value);
	}, [overlap, plain, name, session]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again when a place it speaks of changed.
	useEffect(() => void load(), [load, stamp]);
	// Nothing is offered before all it would allow can be named.
	if (standing === undefined || places === undefined || (machine !== undefined && machineName === undefined))
		return <ErrorLine text={unread ?? unplaced} />;
	const asks: Asks = saved ? { kind: "saved" } : asksOf(standing, replaces, machine, another);

	const pending = action.pending || form.pending;
	/** Does `act`, then tells the agent; `act` answers `false` when a key of the name is in one of the places already. */
	const settle = async (act: (ctx: Context) => Promise<boolean>) => {
		if (!form.canAnswer) return false;
		setTaken(false);
		const done = await action.run(act);
		if (done.kind !== "done") {
			// What the card is about may have changed: it says how that is now.
			await load();
			return false;
		}
		if (!done.value) {
			setTaken(true);
			await load();
			return false;
		}
		setSaved(true);
		await form.answer({});
		return true;
	};
	/** Allows a key where this session works: in `place` (left out: where it is allowed already) and on its machine. */
	const allow = async (row: KeyRow, place: WorkspaceId | null | undefined, ctx: Context) => {
		const more = { ...(place === undefined ? {} : { place }), ...(machine === undefined ? {} : { machine }) };
		return (await held.plain.extend({ key: row.key, seen: row.scope, ...more }, ctx)).kind === "saved";
	};
	const decline = (
		<Button disabled={pending} hierarchy="tertiary" onClick={() => void form.decline()}>
			{t("askDecline")}
		</Button>
	);
	const tell = (
		<Button data-secrets-tell="" onClick={() => void form.answer({})} pending={pending}>
			{t("askTell")}
		</Button>
	);
	const body = () => {
		switch (asks.kind) {
			case "value":
				return (
					<ValueForm
						decline={decline}
						compact={form.compact}
						machineName={machineName}
						name={name}
						noProject={t("askNoPlace")}
						onSave={(value, scope) =>
							settle(async (ctx) => {
								if (asks.replaces !== null) {
									await held.plain.replace({ key: asks.replaces.key, value, seen: asks.replaces.scope }, ctx);
									return machine === undefined || allow(asks.replaces, undefined, ctx);
								}
								const about = form.why.trim();
								const saved = await held.plain.add(
									{ name, value, about, scope, ...(machine === undefined ? {} : { machine }) },
									ctx,
								);
								return saved.kind === "saved";
							})
						}
						pending={pending}
						place={standing.place}
						places={places}
						replaces={asks.replaces}
						url={form.input.url}
					/>
				);
			case "others":
				return (
					<>
						<Others
							name={name}
							noProject={t("askNoProject")}
							onAllow={(row) => void settle((ctx) => allow(row, standing.place, ctx))}
							pending={pending}
							places={places}
							standing={standing}
						/>
						<MachineLine name={machineName} />
						<div className={styles.ends}>
							{decline}
							<Button
								data-secrets-another=""
								disabled={pending}
								hierarchy="secondary"
								onClick={() => setAnother(true)}
							>
								{t("askAnother")}
							</Button>
						</div>
					</>
				);
			case "allow":
				return (
					<>
						<Text data-secrets-machine="">{t("askAllow", name, machineName ?? "")}</Text>
						<div className={styles.ends}>
							{decline}
							<Button
								data-secrets-allow=""
								onClick={() => void settle((ctx) => allow(asks.row, undefined, ctx))}
								pending={pending}
							>
								{t("askAllowAct", machineName ?? "")}
							</Button>
						</div>
					</>
				);
			case "there":
				return (
					<>
						<Text data-secrets-there="">{t("askThere", name)}</Text>
						<div className={styles.ends}>{tell}</div>
					</>
				);
			case "saved":
				return (
					<>
						<Text data-secrets-saved="">{t("askNotTold", name)}</Text>
						<div className={styles.ends}>{tell}</div>
					</>
				);
		}
	};
	return (
		<Stack align="stretch" gap={form.compact ? "small" : "medium"}>
			{body()}
			<ErrorLine text={taken && asks.kind !== "there" ? t("askTaken", name) : action.error} />
		</Stack>
	);
}

/**
 * The keys of the name that are kept elsewhere, each with where, and a button that says what it allows: the project
 * asked for, or everywhere for a chat or a plugin in none.
 */
export function Others({
	name,
	standing,
	noProject,
	places,
	pending,
	onAllow,
}: {
	readonly name: string;
	readonly standing: Standing;
	readonly places: readonly Place[];
	/** Why nothing less than everywhere would do. */
	readonly noProject: string;
	readonly pending: boolean;
	readonly onAllow: (row: KeyRow) => void;
}) {
	const { t } = useMessages(messages);
	const label = usePlaceLabel(places);
	const { place, others } = standing;
	return (
		<>
			{place === null ? <Text>{noProject}</Text> : null}
			{others.map((row) => (
				<div className={styles.other} data-secrets-other="" key={row.key}>
					<span className={styles.otherWords}>
						<Text>
							{t(
								"askKept",
								name,
								row.scope.kind === "places" ? row.scope.places.map(label).join(", ") : t("everywhere"),
							)}
						</Text>
						{row.about === "" ? null : <Text className={styles.muted}>{row.about}</Text>}
					</span>
					<Button data-secrets-use="" disabled={pending} hierarchy="secondary" onClick={() => onAllow(row)}>
						{place === null ? t("askAllowAll") : t("askAllowIn", label(place))}
					</Button>
				</div>
			))}
		</>
	);
}

/** Takes a value and says before Save where the key will be used. Nothing wider than the request's project is preset. */
export function ValueForm({
	compact,
	name,
	url,
	machineName,
	place,
	places,
	noProject,
	replaces,
	pending,
	decline,
	onSave,
}: {
	readonly compact: boolean;
	readonly name: string;
	readonly url?: string | undefined;
	/** The machine a save also allows; left out: none. */
	readonly machineName?: string | undefined;
	readonly place: Standing["place"];
	readonly places: readonly Place[];
	/** What it means to have no project, for whoever asks. */
	readonly noProject: string;
	/** The key whose value is replaced: where it is used stays. */
	readonly replaces: KeyRow | null;
	readonly pending: boolean;
	readonly decline: React.ReactNode;
	/** Saves; whether it did. */
	readonly onSave: (value: string, scope: Scope) => Promise<boolean>;
}) {
	const { t } = useMessages(messages);
	const label = usePlaceLabel(places);
	const words = useSaveWords(places);
	const [value, setValue] = useState("");
	/** What the owner chose, and for which project: once the chat moves to another, they choose anew. */
	const [chosen, setChosen] = useState<{ readonly for: Standing["place"]; readonly scope: Scope | undefined }>();
	const own: Scope | undefined = place === null ? undefined : { kind: "places", places: [place] };
	const scope = replaces !== null ? replaces.scope : chosen?.for === place ? chosen.scope : own;
	const choose = (next: Scope | undefined) => setChosen({ for: place, scope: next });
	const link = linkOf(url);
	const ready = savable(value) && scope !== undefined;
	const save = async () => {
		if (!ready || pending) return;
		if (await onSave(value, scope)) setValue("");
	};
	return (
		<Form aria-label={t(replaces !== null ? "askReplace" : "askSave", name)} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap={compact ? "small" : "medium"}>
				<ValueField
					label={replaces !== null ? t("newValue") : t("value")}
					onChange={setValue}
					onEnter={() => void save()}
					value={value}
				/>
				{replaces !== null ? (
					<Text className={styles.muted}>{t("askReplaces")}</Text>
				) : place === null || own === undefined ? (
					<>
						<Text>{noProject}</Text>
						<WhereField onChange={choose} scope={scope} />
					</>
				) : (
					<SegmentedControl.Root<Scope["kind"]>
						aria-label={t("askUse")}
						className={styles.choice}
						data-secrets-scope=""
						density="compact"
						onValueChange={([next]) => {
							if (next !== undefined) choose(next === "places" ? own : EVERYWHERE);
						}}
						value={scope === undefined ? [] : [scope.kind]}
					>
						<SegmentedControl.Item value="places">
							<span>{t("onlyPlace", label(place))}</span>
						</SegmentedControl.Item>
						<SegmentedControl.Item value="everywhere">{t("everywhere")}</SegmentedControl.Item>
					</SegmentedControl.Root>
				)}
				<MachineLine name={machineName} />
				<div className={styles.ends}>
					{link === undefined ? null : (
						<ButtonLink
							data-secrets-get=""
							hierarchy="tertiary"
							href={link.href}
							iconEnd={<OpenInNewIcon />}
							rel="noreferrer noopener"
							target="_blank"
						>
							{t("askGet", link.host)}
						</ButtonLink>
					)}
					{decline}
					<Button data-secrets-save="" disabled={!ready} pending={pending} type="submit">
						{replaces !== null ? t("askReplaceAct") : words(scope)}
					</Button>
				</div>
			</Stack>
		</Form>
	);
}

/**
 * The name of `machine` as the owner knows it, with its id for one they can't see; `undefined` while it isn't known, and
 * for no machine.
 */
function useMachineName(machine: MachineId | undefined, session: SessionId): string | undefined {
	const { t } = useMessages(messages);
	const machines = useMachines(session);
	if (machine === undefined || machines.kind === "loading") return undefined;
	const row = machines.kind === "ready" ? machines.rows.find((each) => each.machine === machine) : undefined;
	return row?.name ?? `${t("anotherMachine")} (${machine})`;
}

function MachineLine({ name }: { readonly name: string | undefined }) {
	const { t } = useMessages(messages);
	if (name === undefined) return null;
	return (
		<Text className={styles.muted} data-secrets-machine="">
			{t("askMachine", name)}
		</Text>
	);
}

/** The address an agent gave, when it may be a link: `https` alone, shown by its whole host name. */
function linkOf(url: string | undefined): { readonly href: string; readonly host: string } | undefined {
	if (url === undefined || !URL.canParse(url)) return undefined;
	const { protocol, host, href, username, password } = new URL(url);
	return protocol === "https:" && username === "" && password === "" ? { href, host } : undefined;
}
