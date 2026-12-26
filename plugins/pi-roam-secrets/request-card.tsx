// An agent's card for a key, in the conversation and the Inbox alike. What it asks depends on what the owner has: a new
// value, a key kept to other places that could be used here too, or one that may not go to this session's machine yet.
// The value goes from the field to the owner's object and nowhere else: it isn't the request's draft or answer, which
// are stored. Saved first, answered then; when only the answer fails, only the answer is tried again.

import { Button, ButtonLink, Form, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, SessionId, Static } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	ErrorLine,
	type Held,
	OpenInNewIcon,
	type RequestFormProps,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useEffect, useState } from "react";
import type { KeyRequest } from "./contract.ts";
import { messages } from "./messages.ts";
import { EVERYWHERE, type KeyRow, OwnKeys, type Scope, type Standing } from "./own.ts";
import styles from "./secrets.module.css";
import { ValueField } from "./value-field.tsx";

type Props = RequestFormProps<Static<typeof KeyRequest.input>, Static<typeof KeyRequest.answer>>;

const NO_READ = [] as const;
type HeldOwn = Held<typeof OwnKeys, typeof NO_READ>;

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
	| { readonly kind: "other"; readonly row: KeyRow }
	| { readonly kind: "allow"; readonly row: KeyRow }
	| { readonly kind: "there" }
	| { readonly kind: "saved" };

function asksOf({ here, other }: Standing, replaces: boolean, away: boolean): Asks {
	if (here !== null && replaces) return { kind: "value", replaces: here };
	if (here !== null) return away && !here.elsewhere ? { kind: "allow", row: here } : { kind: "there" };
	return other !== null ? { kind: "other", row: other } : { kind: "value", replaces: null };
}

function Ask({ form, held }: { readonly form: Props; readonly held: HeldOwn }) {
	const { t } = useMessages(messages);
	const { name, replaces, machine } = form.input;
	const session = form.session ?? (form.workspace as unknown as SessionId);
	const away = machine !== undefined;
	const { overlap, error: unread } = useAction(held);
	const action = useAction(held);
	const [standing, setStanding] = useState<Standing>();
	const [asks, setAsks] = useState<Asks>();
	useEffect(() => {
		let stale = false;
		void overlap((ctx) => held.plain.standing({ name, session }, ctx)).then((found) => {
			if (stale || found.kind !== "done") return;
			setStanding(found.value);
			setAsks((now) => now ?? asksOf(found.value, replaces, away));
		});
		return () => {
			stale = true;
		};
	}, [held.plain, overlap, name, session, replaces, away]);
	if (standing === undefined || asks === undefined) return <ErrorLine text={unread} />;

	const pending = action.pending || form.pending;
	/** Does `act`, then tells the agent; `act` answers `false` when somebody was faster. */
	const settle = async (act: (ctx: Context) => Promise<boolean>) => {
		if (!form.canAnswer) return false;
		const done = await action.run(act);
		if (done.kind !== "done") return false;
		setAsks(done.value ? { kind: "saved" } : { kind: "there" });
		if (done.value) await form.answer({});
		return true;
	};
	const allow = async (row: KeyRow, scope: Scope | undefined, ctx: Context) => {
		const change = { ...(scope === undefined ? {} : { scope }), ...(away ? { elsewhere: true } : {}) };
		return (await held.plain.change({ key: row.key, ...change }, ctx)).kind === "saved";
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
						form={form}
						onSave={(value, scope) =>
							settle(async (ctx) => {
								if (asks.replaces !== null) {
									await held.plain.replace({ key: asks.replaces.key, value }, ctx);
									return !away || allow(asks.replaces, undefined, ctx);
								}
								const about = form.why.trim();
								const saved = await held.plain.add({ name, value, about, scope, elsewhere: away }, ctx);
								return saved.kind === "saved";
							})
						}
						pending={pending}
						place={asks.replaces === null ? standing.place : null}
						replaces={asks.replaces !== null}
						session={session}
					/>
				);
			case "other":
				return (
					<>
						<Text data-secrets-other="">{t("askOther", name)}</Text>
						{away ? <MachineLine machine={machine} session={session} /> : null}
						<div className={styles.ends}>
							{decline}
							<Button
								data-secrets-another=""
								disabled={pending}
								hierarchy="secondary"
								onClick={() => setAsks({ kind: "value", replaces: null })}
							>
								{t("askAnother")}
							</Button>
							<Button
								data-secrets-use=""
								onClick={() => void settle((ctx) => allow(asks.row, widened(asks.row.scope, standing), ctx))}
								pending={pending}
							>
								{t("askOtherUse")}
							</Button>
						</div>
					</>
				);
			case "allow":
				return (
					<>
						<AllowLine machine={machine} name={name} session={session} />
						<div className={styles.ends}>
							{decline}
							<Button
								data-secrets-allow=""
								onClick={() => void settle((ctx) => allow(asks.row, undefined, ctx))}
								pending={pending}
							>
								{t("askAllowAct")}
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
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** `scope` with the request's place in it too; everywhere for a session in no project. */
function widened(scope: Scope, { place }: Standing): Scope {
	if (place === null || scope.kind === "everywhere") return EVERYWHERE;
	return { kind: "places", places: [...scope.places, place.workspace] };
}

function ValueForm({
	form,
	place,
	replaces,
	pending,
	decline,
	session,
	onSave,
}: {
	readonly form: Props;
	readonly place: Standing["place"];
	readonly replaces: boolean;
	readonly pending: boolean;
	readonly decline: React.ReactNode;
	readonly session: SessionId;
	/** Saves; whether it did. */
	readonly onSave: (value: string, scope: Scope) => Promise<boolean>;
}) {
	const { t } = useMessages(messages);
	const { name, machine } = form.input;
	const [value, setValue] = useState("");
	// The narrower choice first: a key for everywhere is the owner's to say.
	const [only, setOnly] = useState(place !== null);
	const link = linkOf(form.input.url);
	const empty = value.trim() === "";
	const save = async () => {
		if (empty || pending) return;
		const scope: Scope = only && place !== null ? { kind: "places", places: [place.workspace] } : EVERYWHERE;
		if (await onSave(value, scope)) setValue("");
	};
	return (
		<Form aria-label={t(replaces ? "askReplace" : "askSave", name)} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap={form.compact ? "small" : "medium"}>
				<ValueField
					label={replaces ? t("newValue") : t("value")}
					onChange={setValue}
					onEnter={() => void save()}
					value={value}
				/>
				{place === null ? null : (
					<SegmentedControl.Root<"place" | "everywhere">
						aria-label={t("askUse")}
						className={styles.choice}
						data-secrets-scope=""
						density="compact"
						onValueChange={([next]) => {
							if (next !== undefined) setOnly(next === "place");
						}}
						value={[only ? "place" : "everywhere"]}
					>
						<SegmentedControl.Item value="place">
							<span>{t("onlyPlace", place.name)}</span>
						</SegmentedControl.Item>
						<SegmentedControl.Item value="everywhere">{t("everywhere")}</SegmentedControl.Item>
					</SegmentedControl.Root>
				)}
				{replaces ? <Text className={styles.muted}>{t("askReplaces")}</Text> : null}
				{machine === undefined ? null : <MachineLine machine={machine} session={session} />}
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
					<Button data-secrets-save="" disabled={empty} pending={pending} type="submit">
						{t(replaces ? "askReplaceAct" : "save")}
					</Button>
				</div>
			</Stack>
		</Form>
	);
}

type OnMachine = { readonly machine: MachineId | undefined; readonly session: SessionId };

/** The name of the session's machine, as the owner knows it. */
function useMachineName({ machine, session }: OnMachine): string {
	const { t } = useMessages(messages);
	const machines = useMachines(session);
	const row = machines.kind === "ready" ? machines.rows.find((each) => each.machine === machine) : undefined;
	return row?.name ?? t("anotherMachine");
}

function MachineLine(at: OnMachine) {
	const { t } = useMessages(messages);
	return (
		<Text className={styles.muted} data-secrets-machine="">
			{t("askMachine", useMachineName(at))}
		</Text>
	);
}

function AllowLine({ name, ...at }: OnMachine & { readonly name: string }) {
	const { t } = useMessages(messages);
	return <Text data-secrets-machine="">{t("askAllow", name, useMachineName(at))}</Text>;
}

/** The address an agent gave, when it may be a link: `https` alone, shown by its whole host name. */
function linkOf(url: string | undefined): { readonly href: string; readonly host: string } | undefined {
	if (url === undefined || !URL.canParse(url)) return undefined;
	const { protocol, host, href, username, password } = new URL(url);
	return protocol === "https:" && username === "" && password === "" ? { href, host } : undefined;
}
