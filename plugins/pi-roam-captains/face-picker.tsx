// Choosing a captain's face: a drawn one, or a picture from this device, made small before it is sent.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, UploadFileIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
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
	const file = useRef<HTMLInputElement>(null);
	const [unreadable, setUnreadable] = useState(false);
	const upload = async (picked: File | undefined) => {
		if (picked === undefined) return;
		try {
			const face = await pictureOf(picked);
			setUnreadable(false);
			onPick(face);
		} catch {
			setUnreadable(true);
		}
	};
	const own = value.startsWith("data:") ? [value] : [];
	return (
		<fieldset className={styles.faces} data-captain-faces="" disabled={disabled}>
			<legend>{t("face")}</legend>
			{[...own, ...DRAWN_FACES].map((face, index) => (
				<button
					aria-label={face === own[0] ? t("face") : t("drawnFace", index + 1 - own.length)}
					aria-pressed={face === value}
					className={styles.pick}
					key={face}
					onClick={() => onPick(face)}
					type="button"
				>
					<img alt="" src={faceUrl(face, "")} />
				</button>
			))}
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
