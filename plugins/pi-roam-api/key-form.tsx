// The form of a new key, and the one time its text is shown. The text is in this component's state alone: closing the
// sheet forgets it.

import { Button, CopyButton } from "@earendil-works/elanor-react";
import {
	type Context,
	compareNames,
	type EpochMs,
	epochNow,
	PI_WORKSPACE,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	CheckRow,
	ErrorLine,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useMessages,
	useRolePlaces,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./api.module.css";
import { type Lasts, messages } from "./messages.ts";
import { NAME_MAX, type NewKey, PROJECTS_MAX } from "./own.ts";
import { Warning } from "./warning.tsx";

const LASTS: readonly Lasts[] = ["7", "30", "90", "365", "never"];
const DAY = 86_400_000;

/** The projects the owner reaches, by name. */
export function useProjects() {
	const places = useRolePlaces(PI_WORKSPACE, { containers: true });
	if (places.kind !== "ready") return { rows: [], loading: places.kind === "loading" };
	return { rows: places.rows.filter(({ kind }) => kind === Project.name).sort(compareNames), loading: false };
}

type KeyFormProps = {
	readonly make: (made: NewKey, ctx: Context) => Promise<{ readonly key: string }>;
	/** Whether the API answers now. */
	readonly on: boolean;
	readonly onClose: () => void;
};

/** The sheet: the form, then the key it made. */
export function KeyForm({ make, on, onClose }: KeyFormProps) {
	const { t } = useMessages(messages);
	const [made, setMade] = useState<string>();
	return (
		<SheetFrame onClose={onClose} title={t(made === undefined ? "newKey" : "keyMade").replace("…", "")}>
			{made === undefined ? (
				<Form make={make} onClose={onClose} onMade={setMade} />
			) : (
				<Made on={on} onClose={onClose} token={made} />
			)}
		</SheetFrame>
	);
}

function Made({ token, on, onClose }: { readonly token: string; readonly on: boolean; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("keyMadeWhat")}</RowNote>
			<div className={styles.address}>
				<code className={styles.code} data-api-made="">
					{token}
				</code>
				<CopyButton aria-label={t("copyKey")} value={token} />
			</div>
			{on ? null : <RowNote>{t("stillOff")}</RowNote>}
			<div className={styles.actions}>
				<Button data-api-done="" hierarchy="primary" onClick={onClose}>
					{t("done")}
				</Button>
			</div>
		</>
	);
}

function Form({
	make,
	onClose,
	onMade,
}: Pick<KeyFormProps, "make" | "onClose"> & { readonly onMade: (key: string) => void }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const projects = useProjects();
	const [name, setName] = useState("");
	const [send, setSend] = useState(false);
	const [start, setStart] = useState(false);
	const [limited, setLimited] = useState(false);
	const [picked, setPicked] = useState<readonly WorkspaceId[]>([]);
	const [lasts, setLasts] = useState<Lasts>("90");
	const ready = name.trim() !== "" && (!limited || picked.length > 0) && !action.pending;
	const submit = async () => {
		if (!ready) return;
		const expiresAt = lasts === "never" ? null : ((epochNow() + Number(lasts) * DAY) as EpochMs);
		const asked = { name: name.trim(), send, start, projects: limited ? [...picked] : null, expiresAt };
		const answer = await action.run((ctx) => make(asked, ctx));
		if (answer.kind === "done") onMade(answer.value.key);
	};
	return (
		<div data-api-form="">
			<RowList>
				<InputRow
					autoFocus
					data={{ "data-api-name": "" }}
					label={t("keyName")}
					onChange={(value) => setName(value.slice(0, NAME_MAX))}
					onSubmit={() => void submit()}
					placeholder={t("keyNameHint")}
					value={name}
				/>
				<PickRow
					data={{ "data-api-lasts": "" }}
					label={t("lasts")}
					onPick={setLasts}
					options={LASTS.map((value) => ({ value, label: t("lastsFor", value) }))}
					presentation="dropdown"
					value={lasts}
				/>
			</RowList>
			<RowHeading>{t("may")}</RowHeading>
			<RowList>
				<ValueRow description={t("readWhat")} label={t("read")} value={t("always")} />
				<CheckRow checked={send} data={{ "data-api-send": "" }} label={t("send")} onChange={setSend} />
				<CheckRow checked={start} data={{ "data-api-start": "" }} label={t("start")} onChange={setStart} />
			</RowList>
			{send || start ? (
				<div data-api-danger="">
					<Warning title={t("danger")} what={t("dangerWhat")} />
				</div>
			) : (
				<RowNote>{t("readCare")}</RowNote>
			)}
			<div className={styles.gap} />
			<RowList>
				<PickRow
					data={{ "data-api-where": "" }}
					description={limited ? undefined : t("allProjectsWhat")}
					label={t("projects")}
					onPick={(where) => setLimited(where === "some")}
					options={[
						{ value: "all", label: t("allProjects") },
						{ value: "some", label: t("someProjects") },
					]}
					presentation="dropdown"
					value={limited ? "some" : "all"}
				/>
				{!limited
					? null
					: projects.rows.map(({ workspace, name: label }) => (
							<CheckRow
								checked={picked.includes(workspace)}
								data={{ "data-api-project": workspace }}
								disabled={picked.length >= PROJECTS_MAX && !picked.includes(workspace)}
								key={workspace}
								label={label}
								onChange={(on) =>
									setPicked(on ? [...picked, workspace] : picked.filter((each) => each !== workspace))
								}
							/>
						))}
			</RowList>
			{limited && !projects.loading && projects.rows.length === 0 ? <RowNote>{t("noProjects")}</RowNote> : null}
			{limited && (send || start) ? <RowNote>{t("limitWhat")}</RowNote> : null}
			<ErrorLine text={action.error} />
			<div className={styles.actions}>
				<Button hierarchy="secondary" onClick={onClose}>
					{t("cancel")}
				</Button>
				<Button data-api-make="" disabled={!ready} hierarchy="primary" onClick={() => void submit()}>
					{t("makeKey")}
				</Button>
			</div>
		</div>
	);
}
