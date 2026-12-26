import { IconButton, type IconButtonProps } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	CloseIcon,
	createPortal,
	OpenInNewIcon,
	UndoIcon,
	useCommandKeys,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { messages } from "../messages.ts";
import { type Call, callActions, IDLE_ENDED, isCall, useCall, useMove } from "./call.tsx";
import styles from "./call-window.module.css";
import { commands } from "./commands.ts";
import { FailureText } from "./failure.tsx";
import { Floating } from "./floating.tsx";
import { AudioIcon } from "./icons.tsx";
import { canPopOut, openPopOut, type PopOut } from "./pop-out.ts";

const info = ["info"] as const;

/** The only call controls. They follow the caller around Roam, and out of it. */
export function CallWindow() {
	const { t } = useMessages(messages);
	const call = useCall();
	const [popped, setPopped] = useState<PopOut>();
	const calling = isCall(call);
	useEffect(() => {
		if (!calling) popped?.close();
	}, [calling, popped]);
	useEffect(() => () => popped?.close(), [popped]);
	if (!call) return null;
	if (!isCall(call))
		return (
			<Floating>
				{call === IDLE_ENDED ? (
					<output className={styles.ended}>{t("idleEnded")}</output>
				) : (
					<FailureText failure={call} session={call.session} onLeave={callActions.stop} />
				)}
				<CallButton label={t("dismiss")} onClick={callActions.stop}>
					<CloseIcon />
				</CallButton>
			</Floating>
		);
	// Closing that window ends the call.
	const popOut = async () =>
		setPopped(
			await openPopOut(() => {
				setPopped(undefined);
				callActions.stop();
			}),
		);
	return popped ? (
		createPortal(
			<div className={styles.popped}>
				<Controls call={call}>
					<CallButton label={t("popIn")} onClick={() => setPopped(undefined)}>
						<UndoIcon />
					</CallButton>
				</Controls>
			</div>,
			popped.body,
		)
	) : (
		<Floating>
			<Controls call={call}>
				{canPopOut && (
					<CallButton label={t("popOut")} onClick={() => void popOut()}>
						<OpenInNewIcon />
					</CallButton>
				)}
			</Controls>
		</Floating>
	);
}

/** Plain titles, because Roam's tooltips would open in the page behind a popped-out window. */
function CallButton({
	label,
	shortcut,
	...props
}: IconButtonProps & { label: string; shortcut?: string | null | undefined }) {
	return (
		<IconButton
			density="compact"
			hierarchy="tertiary"
			aria-label={label}
			title={shortcut ? `${label} · ${shortcut}` : label}
			{...props}
		/>
	);
}

function Controls({ call, children }: { call: Call; children: ReactNode }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const moving = !!useMove();
	const endKey = useCommandKeys(commands.voice);
	const muteKey = useCommandKeys(commands.mute);
	const { session, ready, muted, silenced, paused, notice, stage, since, hangsUpAt, tasks, handle } = call;
	const now = useNow(since !== undefined);
	const hold = useWorkspace(session, info);
	const connected = ready && stage === "connected";
	const listening = connected && !muted && !paused;
	const status = moving
		? t("moving")
		: hangsUpAt !== undefined
			? t("hangingUp", Math.max(0, Math.ceil((hangsUpAt - now) / 1000)))
			: !connected
				? t(stage === "reconnecting" ? stage : "connecting")
				: t(paused ? "paused" : muted ? "muted" : "listening");
	const detail = notice || (tasks ? t("working", tasks) : "");
	return (
		<>
			<span className={styles.dot} data-state={listening ? "call" : connected ? "muted" : "connecting"} />
			<div className={styles.about}>
				<button
					type="button"
					className={styles.name}
					title={t("openChat")}
					onClick={() => links.open({ kind: "workspace", workspace: session })}
				>
					{hold.kind === "ready" ? hold.held.data.info.name : ""}
				</button>
				<output className={styles.status} title={status}>
					{status}
				</output>
				{detail && <output className={styles.detail}>{detail}</output>}
			</div>
			{since !== undefined && (
				<span className={styles.elapsed} role="timer" aria-label={t("elapsed")} title={t("elapsed")}>
					{clock(now - since)}
				</span>
			)}
			{hangsUpAt !== undefined && (
				<CallButton label={t("stay")} semantic="information" onClick={callActions.stay}>
					<CheckIcon />
				</CallButton>
			)}
			{paused && (
				<CallButton label={t("resume")} semantic="information" onClick={() => handle.resume()}>
					<AudioIcon kind="resume" />
				</CallButton>
			)}
			<CallButton
				label={t(muted ? "unmuteMic" : "muteMic")}
				shortcut={muteKey}
				aria-pressed={muted}
				disabled={!ready}
				onClick={callActions.mute}
			>
				<AudioIcon kind="mic" off={muted} />
			</CallButton>
			<CallButton
				label={t(silenced ? "sound" : "silence")}
				aria-pressed={silenced}
				disabled={!ready}
				onClick={callActions.silence}
			>
				<AudioIcon kind="speaker" off={silenced} />
			</CallButton>
			{children}
			<CallButton label={t("stop")} shortcut={endKey} semantic="negative" onClick={callActions.stop}>
				<CloseIcon />
			</CallButton>
		</>
	);
}
/** The time now, read again each second while `ticking`. */
function useNow(ticking: boolean) {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [ticking]);
	return now;
}

/** `ms` as `m:ss`, or `h:mm:ss` from an hour on. */
export function clock(ms: number) {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	const pair = (value: number) => String(value).padStart(2, "0");
	const minutes = Math.floor(seconds / 60);
	return minutes < 60
		? `${minutes}:${pair(seconds % 60)}`
		: `${Math.floor(minutes / 60)}:${pair(minutes % 60)}:${pair(seconds % 60)}`;
}
