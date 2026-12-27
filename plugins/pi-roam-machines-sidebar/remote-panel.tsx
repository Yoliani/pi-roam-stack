// A session or project of another machine's Pi, shown in the coding app's main area in place of what stood there: the
// sidebar beside it stays in use, and choosing anything else there closes it. It is a modal route, so it lives in this page's own address: nothing
// leaves the window, which the Mac app would open elsewhere. What it shows are the app's own session and start screen,
// over that Pi (`remote-host.tsx`).

import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ChatBubbleIcon,
	ComputerIcon,
	createPortal,
	ErrorLine,
	navigate,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { SessionFrame, StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import {
	CommandScopeProvider,
	type ModalRouteProps,
	useModalRouteHref,
	useOverlayCommandScope,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLook } from "./look-store.ts";
import { messages } from "./messages.ts";
import { ProjectIcon } from "./project-icon.tsx";
import { RemoteHost } from "./remote-host.tsx";
import { readAgain, useRemoteList } from "./remote-list.ts";
import styles from "./remote-panel.module.css";
import { NO_PROJECT, RemotePlace, type RemoteRoute, remoteRoute } from "./remote-route.ts";

export function RemotePanel({ route, close }: ModalRouteProps<RemoteRoute>) {
	const { kind, root, machine, id, folder } = route.value;
	const { t } = useMessages(messages);
	const { answer, error } = useRemoteList(root, machine);
	const machines = useMachines(root);
	const { main, railHidden } = useMain();
	const scope = useOverlayCommandScope();
	const href = useModalRouteHref();
	const [elsewhere, setElsewhere] = useState(false);
	const at = machines.kind === "ready" ? machines.rows.find((row) => row.machine === machine)?.name : undefined;
	useEscape(close);
	const project = id === NO_PROJECT ? answer?.root : answer?.projects.find((each) => each.id === id)?.id;
	/** A link in the other Pi's screens names its places by ids this Pi doesn't know: those it lists open here. */
	const onClick = (event: MouseEvent) => {
		const link = event.target instanceof Element ? event.target.closest("a") : null;
		const named = link === null || link.origin !== location.origin ? undefined : placeOf(link.pathname);
		if (named === undefined || event.metaKey || event.ctrlKey || event.shiftKey) return;
		event.preventDefault();
		event.stopPropagation();
		const to = answer?.sessions.some((each) => each.id === named)
			? "session"
			: answer?.projects.some((each) => each.id === named)
				? "project"
				: undefined;
		setElsewhere(to === undefined);
		if (to !== undefined)
			navigate(href(RemotePlace, remoteRoute.format({ kind: to, root, machine, id: named as WorkspaceId })));
	};
	if (main === undefined) return null;
	const shown = kind === "session" ? answer?.sessions.find((each) => each.id === id) : undefined;
	const panel = (
		<section
			aria-label={at ?? t("anotherMachine")}
			className={styles.panel}
			data-remote-panel={kind}
			onClickCapture={onClick}
			ref={scope.ref}
		>
			<CommandScopeProvider scope={scope}>
				{/* Nothing else names the session while the sidebar is out of view, as with this Pi's own. */}
				{railHidden && shown !== undefined ? <Title at={at} name={shown.name} project={shown.parent} /> : null}
				{elsewhere ? <p className={styles.note}>{t("opensThere")}</p> : null}
				{answer === undefined ? (
					error === undefined ? (
						<StateNote>{t("remoteReading")}</StateNote>
					) : (
						<ErrorLine text={error} />
					)
				) : answer.server === undefined ? (
					<StateNote>{t("noServer")}</StateNote>
				) : kind === "session" ? (
					<RemoteHost server={answer.server}>
						<SessionFrame session={id as WorkspaceId as SessionId} />
					</RemoteHost>
				) : project === undefined ? (
					<StateNote>{t("notFound")}</StateNote>
				) : (
					<>
						{/* Its sentence names the project alone, which this device may have too. */}
						{at === undefined ? null : (
							<p className={styles.machine} data-start-machine={at}>
								<ComputerIcon />
								{at}
							</p>
						)}
						<RemoteHost server={answer.server} startIn={folder}>
							<div className={styles.start}>
								<div className={styles.startPlace}>
									<StartComposer
										key={folder}
										onStarted={(session) => {
											route.replace({ kind: "session", root, machine, id: session });
											void readAgain(machine);
										}}
										place={project as WorkspaceId}
									/>
								</div>
							</div>
						</RemoteHost>
					</>
				)}
			</CommandScopeProvider>
		</section>
	);
	return main === null ? panel : createPortal(panel, main);
}

/** A session's title: its project's icon where it has a look, else the one every session has. */
function Title({
	name,
	at,
	project,
}: {
	readonly name: string;
	readonly at: string | undefined;
	readonly project: string | undefined;
}) {
	const look = useLook(project);
	return (
		<TitleBarTitle
			icon={project === undefined || look === undefined ? <ChatBubbleIcon /> : <ProjectIcon project={project} />}
			subtitle={at}
			title={name}
		/>
	);
}

/** Why there is no screen here (yet), in its middle. */
function StateNote({ children }: { readonly children: string }) {
	return (
		<output className={styles.state}>
			<ComputerIcon />
			<span>{children}</span>
		</output>
	);
}

/** The place a page address names (`/at/w/<id>`, `/w/<path…>/<id>`). */
function placeOf(path: string): string | undefined {
	const [, ...parts] = path.split("/");
	return parts[0] === "w" || (parts[0] === "at" && parts[1] === "w") ? parts.at(-1) : undefined;
}

/**
 * Escape closes the panel, unless something in it took the key first: the composer stopping the agent or closing its
 * suggestions, a menu, an input method; or it belongs to where the focus is, a terminal or an editor.
 */
function useEscape(close: () => void): void {
	const latest = useRef(close);
	latest.current = close;
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
			const from = event.target instanceof Element ? event.target : undefined;
			if (from?.closest("[role=menu],[role=dialog],[role=listbox],canvas,textarea,input") != null) return;
			latest.current();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}

/** How long the coding app may take to show its main area; without one (another app shows) the panel takes the window. */
const MAIN_MS = 3_000;

type Main = {
	/** The coding app's main area (`null`: none; `undefined`: not there yet). */
	readonly main: HTMLElement | null | undefined;
	/** Whether the sidebar is out of view: collapsed, or a phone's closed drawer. */
	readonly railHidden: boolean;
};

function useMain(): Main {
	const [found, setFound] = useState<Main>({ main: undefined, railHidden: false });
	useLayoutEffect(() => {
		const look = () => {
			const main = document.querySelector<HTMLElement>("[data-coding-app] > main");
			if (main === null) return;
			const railHidden =
				main.dataset.narrow !== undefined || main.parentElement?.querySelector(":scope > [data-collapsed]") != null;
			setFound((was) => (was.main === main && was.railHidden === railHidden ? was : { main, railHidden }));
		};
		look();
		const observer = new MutationObserver(look);
		observer.observe(document.body, {
			subtree: true,
			childList: true,
			attributeFilter: ["data-collapsed", "data-narrow"],
		});
		const late = setTimeout(
			() => setFound((was) => (was.main === undefined ? { ...was, main: null } : was)),
			MAIN_MS,
		);
		return () => {
			observer.disconnect();
			clearTimeout(late);
		};
	}, []);
	return found;
}
