// "Archive finished sessions…": the window that shows which, and archives those ticked. What it is of is in the
// address: everything, a project, or what stands under a machine in the Machines sidebar.

import { Button, SegmentedControl, Text } from "@earendil-works/elanor-react";
import { checkValue, type SessionId, uuidv7, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	NotAvailable,
	type RouteShape,
	SheetFrame,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { messages } from "./messages.ts";
import { rememberMachine, sessionsOf, useCalls, useJob, useRead } from "./on-page.ts";
import type { Row, Scope } from "./own.ts";
import { PickList, usePicks } from "./pick-list.tsx";
import { tidyPlugin } from "./plugin.ts";
import { Progress } from "./progress.tsx";
import styles from "./tidy.module.css";

export const ArchiveRoute = tidyPlugin.modalRoute("archive");

type Of =
	| { readonly kind: "all" }
	| { readonly kind: "place"; readonly place: WorkspaceId }
	| { readonly kind: "machine"; readonly machine: string };

export const archiveRoute: RouteShape<Of> = {
	parse: ([kind, id, ...rest]) => {
		if (rest.length > 0) return undefined;
		if (kind === undefined) return { value: { kind: "all" }, inner: [] };
		if (id === undefined) return undefined;
		if (kind === "machine") return { value: { kind, machine: id }, inner: [] };
		if (kind !== "place" || checkValue(WorkspaceId, id) !== undefined) return undefined;
		// Cast: checked just now.
		return { value: { kind, place: id as WorkspaceId }, inner: [] };
	},
	format: (of) => (of.kind === "all" ? [] : [of.kind, of.kind === "place" ? of.place : of.machine]),
};

export const openArchive = (of: Of) => openModalRoute(ArchiveRoute, archiveRoute.format(of));
/** Opens it for the sessions the sidebar shows under `machine`. */
export function openForMachine(machine: string, sessions: readonly SessionId[]): void {
	rememberMachine(machine, sessions);
	openArchive({ kind: "machine", machine });
}

export function ArchiveSheet({ route, close }: ModalRouteProps<Of>) {
	const { t } = useMessages(messages);
	const of = route.value;
	// A list of a machine lives as long as the page: loaded anew, it is asked for anew.
	const sessions = of.kind === "machine" ? sessionsOf(of.machine) : [];
	return (
		<SheetFrame onClose={close} title={t("listTitle")}>
			{sessions === undefined ? (
				<NotAvailable />
			) : (
				<Body
					close={close}
					scope={of.kind === "machine" ? { kind: "sessions", sessions: [...sessions].slice(0, 500) } : of}
				/>
			)}
		</SheetFrame>
	);
}

/** The days at rest a list can ask for; a day at first: what was just answered is seldom done with. */
const RESTS = [0, 1, 7, 30];
const DAY = 24 * 60 * 60_000;
const NO_ROWS: readonly Row[] = [];

function Body({ scope, close }: { readonly scope: Scope; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const { calls, error } = useCalls();
	const job = useJob();
	const [round, setRound] = useState(0);
	// Read once: rows that move under a finger are ticked by mistake. Each is judged again before its archive.
	const read = useRead(`${JSON.stringify(scope)}:${round}`, (mine, ctx) => mine.look({ scope }, ctx), true);
	const [rest, setRest] = useState(1);
	const [batch, setBatch] = useState<string>();
	const [now] = useState(() => Date.now());
	const rows =
		read.kind === "ready" ? read.value.rows.filter(({ touchedAt }) => touchedAt <= now - rest * DAY) : NO_ROWS;
	const picks = usePicks(rows);
	const action = useAction();
	const count = picks.picks.length;
	const archive = async () => {
		if (calls === undefined || count === 0) return;
		const id = uuidv7();
		const done = await action.run((ctx) => calls.archive({ batch: id, by: "hand", picks: picks.picks }, ctx));
		if (done.kind === "done") setBatch(id);
	};
	// Its own, or one under way that this window was opened beside.
	const mine = batch !== undefined ? (job?.batch === batch ? job : undefined) : job?.over === false ? job : undefined;
	if (mine !== undefined)
		return (
			<div className={styles.sheet}>
				<Progress calls={calls} job={mine} key={mine.batch} />
				<div className={styles.foot}>
					{mine.over ? (
						<Button
							hierarchy="tertiary"
							onClick={() => {
								setBatch(undefined);
								setRound(round + 1);
							}}
						>
							{t("again")}
						</Button>
					) : null}
					<Button hierarchy="primary" onClick={close}>
						{t(mine.over ? "close" : "hide")}
					</Button>
				</div>
			</div>
		);
	if (error !== undefined || read.kind === "failed")
		return <ErrorLine text={error ?? (read.kind === "failed" ? read.error : "")} />;
	return (
		<div className={styles.sheet} data-tidy-list={read.kind}>
			<Text className={styles.quiet}>{t("listIntro")}</Text>
			<div className={styles.rest}>
				<span className={styles.quiet} id="tidy-rest">
					{t("rest")}
				</span>
				<SegmentedControl.Root
					aria-labelledby="tidy-rest"
					// A press on the one chosen would clear it: one always is.
					onValueChange={([next]) => next !== undefined && setRest(Number(next))}
					value={[String(rest)]}
				>
					{RESTS.map((days) => (
						<SegmentedControl.Item data-tidy-rest={days} key={days} value={String(days)}>
							{days === 0 ? t("restAny") : t("restDays", days)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
			{read.kind === "loading" ? (
				<Loading />
			) : (
				<>
					{read.value.unsure.length === 0 ? null : (
						<Text className={styles.warn}>{t("unsureOf", read.value.unsure.join(", "))}</Text>
					)}
					{rows.length === 0 ? (
						<Text className={styles.empty}>{t(read.value.rows.length === 0 ? "none" : "noneYet")}</Text>
					) : (
						<PickList picks={picks} places={scope.kind !== "place"} rows={rows} />
					)}
					{read.value.more ? <Text className={styles.quiet}>{t("moreThere")}</Text> : null}
				</>
			)}
			<div className={styles.foot}>
				<ErrorLine text={action.error} />
				<Button hierarchy="tertiary" onClick={close}>
					{t("cancel")}
				</Button>
				<Button
					data-tidy-archive=""
					disabled={count === 0 || calls === undefined}
					hierarchy="primary"
					onClick={() => void archive()}
					pending={action.pending || batch !== undefined}
				>
					{t("archive", count)}
				</Button>
			</div>
		</div>
	);
}

/** Rows on their way. */
export function Loading() {
	return (
		<div aria-hidden className={styles.loading}>
			<span />
			<span />
			<span />
		</div>
	);
}
