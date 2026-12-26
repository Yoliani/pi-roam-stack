// Choosing a captain's face: a drawn one, or a picture from this device, made small before it is sent. The faces are a
// radio group with one tab stop: the arrows move among them, and only a press, Space or Enter picks, as a pick may be
// saved at once.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, UploadFileIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import styles from "./captains.module.css";
import { DRAWN_FACES, faceUrl, pictureOf } from "./faces.ts";
import { messages } from "./messages.ts";

export function FacePicker({
	value,
	onPick,
	disabled,
}: {
	readonly value: string;
	readonly onPick: (face: string) => void;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const legend = useId();
	const file = useRef<HTMLInputElement>(null);
	const group = useRef<HTMLDivElement>(null);
	// The person's own picture stays on offer while they try drawn ones.
	const [kept, setKept] = useState("");
	const [unreadable, setUnreadable] = useState(false);
	const upload = async (picked: File | undefined) => {
		if (picked === undefined) return;
		try {
			const face = await pictureOf(picked);
			setUnreadable(false);
			setKept(face);
			onPick(face);
		} catch {
			setUnreadable(true);
		}
	};
	const own = value.startsWith("data:") ? value : kept;
	// The current one leaves with the next pick: kept from now on.
	const pick = (face: string) => {
		setKept(own);
		onPick(face);
	};
	const faces = own === "" ? DRAWN_FACES : [own, ...DRAWN_FACES];
	const stop = Math.max(0, faces.indexOf(value));
	const move = (event: KeyboardEvent<HTMLDivElement>) => {
		const buttons = [...(group.current?.querySelectorAll("button") ?? [])];
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1 }[event.key];
		if (at < 0 || to === undefined) return;
		event.preventDefault();
		buttons.at(to % buttons.length)?.focus();
	};
	return (
		<fieldset className={styles.faces} data-captain-faces="" disabled={disabled}>
			<legend id={legend}>{t("face")}</legend>
			<div aria-labelledby={legend} className={styles.choices} onKeyDown={move} ref={group} role="radiogroup">
				{faces.map((face, index) => (
					// biome-ignore lint/a11y/useSemanticElements: an input would pick, and so save, at each arrow
					<button
						aria-checked={face === value}
						aria-label={
							face === own ? t("ownPicture") : t("drawnFace", index - (faces.length - DRAWN_FACES.length))
						}
						className={styles.pick}
						key={face}
						onClick={() => pick(face)}
						role="radio"
						tabIndex={index === stop ? 0 : -1}
						type="button"
					>
						<img alt="" src={faceUrl(face, "")} />
					</button>
				))}
			</div>
			<Button
				density="compact"
				hierarchy="tertiary"
				iconStart={<UploadFileIcon />}
				onClick={() => file.current?.click()}
			>
				{t("upload")}
			</Button>
			<input
				accept="image/*"
				aria-label={t("upload")}
				data-captain-upload=""
				hidden
				onChange={(event) => {
					void upload(event.currentTarget.files?.[0]);
					// The same file picked again is a change too.
					event.currentTarget.value = "";
				}}
				ref={file}
				type="file"
			/>
			{unreadable ? <ErrorLine text={t("notAPicture")} /> : null}
		</fieldset>
	);
}
