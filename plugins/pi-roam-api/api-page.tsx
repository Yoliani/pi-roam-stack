// The API's page, an owner's: the switches, the address, the keys and the way to make one; and its row among the settings
// of This Pi, which leads here.

import { CopyButton, Heading, Text } from "@earendil-works/elanor-react";
import { epochNow, isLoopback } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	type AppProps,
	ConfirmSheet,
	ErrorLine,
	type Held,
	homePath,
	KeyIcon,
	LanIcon,
	NotAvailable,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SwitchRow,
	useAction,
	useHeld,
	useLinkHref,
	useMe,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import styles from "./api.module.css";
import { KeyForm, useProjects } from "./key-form.tsx";
import { messages } from "./messages.ts";
import { API_PATH, ApiSettings, KEYS_MAX, type KeyRow } from "./own.ts";
import { apiPlugin } from "./plugin.ts";
import { Warning } from "./warning.tsx";

/** The page as an app of its own, listed nowhere: the settings lead to it. */
export const ApiApp = apiPlugin.app("settings");

const READ = ["switches", "keys"] as const;

type HeldSettings = Held<typeof ApiSettings, typeof READ>;

/** The row among This Pi's settings: whether the API answers. */
export function ApiSettingRow() {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const hold = useHeld(ApiSettings, {}, READ);
	if (hold.kind !== "ready") return null;
	return (
		<ValueRow
			data={{ "data-api-row": "" }}
			href={href(homePath([], ApiApp))}
			Icon={LanIcon}
			label={t("title")}
			value={t(hold.held.data.switches.on ? "on" : "off")}
		/>
	);
}

/** The page, for an owner alone. */
export function ApiPage(_props: AppProps) {
	const me = useMe();
	const hold = useHeld(ApiSettings, {}, READ);
	if (me?.kind === "person" && !me.owner) return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind !== "ready") return null;
	return (
		<div className={styles.app} data-api-page="">
			<Settings held={hold.held} />
		</div>
	);
}

function Settings({ held }: { readonly held: HeldSettings }) {
	const { t } = useMessages(messages);
	const { switches, keys } = held.data;
	const action = useAction(held);
	const sheet = useSheet();
	const [shown, setShown] = useState<string>();
	const sorted = [...keys].sort((a, b) => b.madeAt - a.madeAt);
	const live = sorted.filter(({ revokedAt }) => revokedAt === null);
	const revoked = sorted.filter(({ revokedAt }) => revokedAt !== null);
	const opened = keys.find(({ id }) => id === shown);
	const address = `${location.origin}${API_PATH}`;
	const rows = (list: readonly KeyRow[]) => (
		<RowList>
			{list.map((row) => (
				<KeyLine key={row.id} onChoose={() => setShown(row.id)} row={row} />
			))}
		</RowList>
	);
	return (
		<div className={styles.page}>
			<div className={styles.head}>
				<Heading level={2}>{t("title")}</Heading>
				<Text className={styles.quiet}>{t("intro")}</Text>
			</div>
			<RowList>
				<SwitchRow
					checked={switches.on}
					data={{ "data-api-on": "" }}
					description={t("turnOnWhat")}
					disabled={action.pending}
					label={t("turnOn")}
					onChange={(on) => void action.run((ctx) => held.plain.turn({ on }, ctx))}
				/>
				<SwitchRow
					checked={switches.outside}
					data={{ "data-api-outside": "" }}
					description={t("outsideWhat")}
					disabled={action.pending}
					label={t("outside")}
					onChange={(outside) => void action.run((ctx) => held.plain.open({ outside }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			{switches.on && switches.outside ? (
				<div data-api-outside-danger="">
					<Warning title={t("outsideDanger")} what={t("outsideDangerWhat")} />
				</div>
			) : null}
			<RowHeading>{t("address")}</RowHeading>
			<div className={styles.address}>
				<code className={styles.code} data-api-address="">
					{address}
				</code>
				<CopyButton aria-label={t("copyAddress")} value={address} />
			</div>
			{switches.outside || isLoopback(new URL(location.href)) ? null : <RowNote>{t("addressOff")}</RowNote>}
			<RowHeading>{t("keys")}</RowHeading>
			{live.length === 0 ? <RowNote>{t("noKeys")}</RowNote> : rows(live)}
			{keys.length >= KEYS_MAX ? (
				<RowNote>{t("tooManyKeys")}</RowNote>
			) : (
				<RowList>
					<ActionRow
						data={{ "data-api-new": "" }}
						Icon={KeyIcon}
						label={t("newKey")}
						onChoose={() => sheet.open("new")}
					/>
				</RowList>
			)}
			{revoked.length === 0 ? null : (
				<>
					<RowHeading>{t("revokedKeys")}</RowHeading>
					{rows(revoked)}
				</>
			)}
			{sheet.isOpen("new") ? (
				<KeyForm make={(made, ctx) => held.plain.make(made, ctx)} on={switches.on} onClose={sheet.close} />
			) : null}
			{opened === undefined ? null : (
				<KeySheet held={held} key={opened.id} onClose={() => setShown(undefined)} row={opened} />
			)}
		</div>
	);
}

/** Whether `row`'s end date is over. */
const isOver = ({ expiresAt }: KeyRow): boolean => expiresAt !== null && expiresAt <= epochNow();

function useKeyWords() {
	const { t } = useMessages(messages);
	return ({ send, start, projects }: KeyRow): string =>
		t(
			"where",
			t(send ? (start ? "canAll" : "canSend") : start ? "canStart" : "canRead"),
			projects === null ? t("everywhere") : t("inProjects", projects.length),
		);
}

function KeyLine({ row, onChoose }: { readonly row: KeyRow; readonly onChoose: () => void }) {
	const { t } = useMessages(messages);
	const words = useKeyWords();
	const used =
		row.usedAt === null ? (
			t("neverUsed")
		) : (
			<>
				{t("usedAgo")} <TimeAgo at={row.usedAt} />
			</>
		);
	return (
		<ValueRow
			data={{ "data-api-key": row.id }}
			description={words(row)}
			Icon={KeyIcon}
			label={row.name}
			onChoose={onChoose}
			value={row.revokedAt !== null ? t("revoked") : isOver(row) ? t("ended") : used}
		/>
	);
}

/** A key's sheet: its limits and times, and the way to end it. */
function KeySheet({
	row,
	held,
	onClose,
}: {
	readonly row: KeyRow;
	readonly held: HeldSettings;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const words = useKeyWords();
	const projects = useProjects();
	const action = useAction(held);
	const [asking, setAsking] = useState(false);
	return (
		<>
			<RowSheet
				data={{ "data-api-key-sheet": row.id }}
				Icon={KeyIcon}
				line={words(row)}
				onClose={onClose}
				title={row.name}
			>
				{({ close }) => (
					<>
						{row.revokedAt === null && (row.send || row.start) ? (
							<Warning title={t("danger")} what={t("dangerWhat")} />
						) : null}
						<RowList>
							{(row.projects ?? []).map((id) => (
								<ValueRow
									key={id}
									label={t("project")}
									value={
										projects.rows.find(({ workspace }) => workspace === id)?.name ??
										(projects.loading ? "" : t("projectGone"))
									}
								/>
							))}
						</RowList>
						<RowList>
							<ValueRow label={t("madeBy")} value={row.personName} />
							<ValueRow label={t("made")} value={t("time", row.madeAt)} />
							<ValueRow label={t("lastUsed")} value={row.usedAt === null ? t("never") : t("time", row.usedAt)} />
							<ValueRow
								label={t("ends")}
								value={row.expiresAt === null ? t("never") : t("time", row.expiresAt)}
							/>
							{row.revokedAt === null ? null : (
								<ValueRow label={t("revoked")} value={t("time", row.revokedAt)} />
							)}
						</RowList>
						<RowList>
							{row.revokedAt === null ? (
								<ActionRow
									danger
									data={{ "data-api-revoke": "" }}
									label={t("revoke")}
									onChoose={() => setAsking(true)}
								/>
							) : (
								<ActionRow
									danger
									data={{ "data-api-remove": "" }}
									disabled={action.pending}
									label={t("remove")}
									onChoose={async () => {
										const { kind } = await action.run((ctx) => held.plain.remove({ id: row.id }, ctx));
										if (kind === "done") close();
									}}
								/>
							)}
						</RowList>
						<ErrorLine text={action.error} />
					</>
				)}
			</RowSheet>
			{asking ? (
				<ConfirmSheet
					act={t("revokeAct")}
					data={{ "data-api-revoke-ask": "" }}
					onClose={() => setAsking(false)}
					onConfirm={(ctx) => held.plain.revoke({ id: row.id }, ctx)}
					text={t("revokeWhat")}
					title={t("revokeAsk", row.name)}
				/>
			) : null}
		</>
	);
}
