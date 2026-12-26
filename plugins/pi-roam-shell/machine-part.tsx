// On a machine's Settings: every command that runs there in the background, whichever session started it, so none runs
// unseen.

import { Button, Link } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useTargetNames,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { MachineSettingsPartProps } from "@earendil-works/pi-roam/v1/web/environments";
import { useEffect, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { inLine, standing, useNow } from "./on-page.ts";
import { type CommandRow, MachineCommands } from "./own.ts";
import styles from "./shell.module.css";

const REVISION = ["revision"] as const;
const NONE: readonly CommandRow[] = [];

export function MachinePart({ workspace, machine, readOnly }: MachineSettingsPartProps) {
	const { t } = useMessages(messages);
	const params = useMemo(() => ({ workspace, machine }), [workspace, machine]);
	const hold = useHeld(MachineCommands, params, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [rows, setRows] = useState<readonly CommandRow[]>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision is what asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let isCurrent = true;
		void overlap((ctx) => held.plain.list({}, ctx)).then((reply) => {
			if (isCurrent && reply.kind === "done") setRows(reply.value.commands);
		});
		return () => {
			isCurrent = false;
		};
	}, [held, revision, overlap]);
	const now = useNow((rows?.length ?? 0) > 0);
	const sessions = useMemo<readonly SessionId[]>(
		() => [...new Set((rows ?? NONE).map(({ session }) => session))],
		[rows],
	);
	const names = useTargetNames({ workspaces: sessions });
	const links = useLinks();
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	// Nothing for somebody who may not use the machine.
	if (held === undefined || rows === undefined) return null;
	return (
		<div data-shell-machine="">
			<RowHeading>{t("onMachine")}</RowHeading>
			{rows.length === 0 ? <RowNote>{t("noneOnMachine")}</RowNote> : null}
			<RowList>
				{rows.map((row) => {
					const name = names.workspaces.get(row.session)?.name;
					return (
						<ValueRow
							control={
								readOnly ? undefined : (
									<Stop
										name={t("stopNamed", inLine(row.command))}
										stop={(ctx) => held.plain.stop({ session: row.session, id: row.id }, ctx)}
										words={t("stop")}
									/>
								)
							}
							key={`${row.session} ${row.id}`}
							label={
								<span className={styles.lines}>
									<span className={styles.line}>{inLine(row.command)}</span>
									<span className={styles.quiet}>
										{standing(row, now, t).words}
										{" · "}
										{name === undefined ? (
											t("hiddenSession")
										) : (
											<Link href={links.href({ kind: "workspace", workspace: row.session })}>{name}</Link>
										)}
									</span>
								</span>
							}
						/>
					);
				})}
			</RowList>
		</div>
	);
}

type StopCall = (ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0]) => Promise<unknown>;

function Stop({ name, words, stop }: { readonly name: string; readonly words: string; readonly stop: StopCall }) {
	const { run, pending, error } = useAction();
	return (
		<span className={styles.act}>
			<Button
				aria-label={name}
				className={styles.press}
				hierarchy="secondary"
				onClick={() => void run(async (ctx) => void (await stop(ctx)))}
				pending={pending}
			>
				{words}
			</Button>
			{error === undefined ? null : <ErrorLine text={error} />}
		</span>
	);
}
