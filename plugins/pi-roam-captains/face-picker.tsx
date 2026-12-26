// Choosing a captain's face: a drawn one, an avatar of the Winkfold library, or an own picture, uploaded, pasted or
// dropped, made small before it is sent. One set of faces shows at a time. The faces are a radio group with one tab stop: the arrows move
// among them, and only a press, Space or Enter picks, as a pick may be saved at once.

import { Button, SegmentedControl, Text } from "@earendil-works/elanor-react";
import { ErrorLine, UploadFileIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import styles from "./captains.module.css";
import { avatarOf, avatarsIn, DRAWN_FACES, faceUrl, PACKS, type Pack, pictureOf } from "./faces.ts";
import { useGivenPicture } from "./given-picture.ts";
import { messages } from "./messages.ts";

/** The sets of faces: the drawn animals, then the library's packs. */
const SETS: readonly (Pack | "animals")[] = ["animals", ...PACKS];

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
	const [trouble, setTrouble] = useState<"notAPicture" | "onlyAnAddress">();
	const [set, setSet] = useState<Pack | "animals">(() => avatarOf(value)?.pack ?? "animals");
	// Reading a picture takes a moment: what was picked or given since then wins.
	const newest = useRef(0);
	const upload = async (picked: File | undefined) => {
		if (picked === undefined) return;
		const mine = ++newest.current;
		const face = await pictureOf(picked).catch(() => undefined);
		if (mine !== newest.current) return;
		setTrouble(face === undefined ? "notAPicture" : undefined);
		if (face === undefined) return;
		setKept(face);
		onPick(face);
	};
	const zone = useRef<HTMLFieldSetElement>(null);
	const dragged = useGivenPicture({
		zone,
		disabled,
		onFile: (given) => void upload(given),
		onAddress: () => setTrouble("onlyAnAddress"),
	});
	const own = value.startsWith("data:") ? value : kept;
	// The current one leaves with the next pick: kept from now on.
	const pick = (face: string) => {
		newest.current += 1;
		setKept(own);
		onPick(face);
	};
	const offered: readonly { readonly face: string; readonly name: string }[] =
		set === "animals" ? DRAWN_FACES.map((face, index) => ({ face, name: t("drawnFace", index) })) : avatarsIn(set);
	const faces = own === "" ? offered : [{ face: own, name: t("ownPicture") }, ...offered];
	const stop = Math.max(
		0,
		faces.findIndex(({ face }) => face === value),
	);
	const move = (event: KeyboardEvent<HTMLDivElement>) => {
		const buttons = [...(group.current?.querySelectorAll("button") ?? [])];
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1 }[event.key];
		if (at < 0 || to === undefined) return;
		event.preventDefault();
		buttons.at(to % buttons.length)?.focus();
	};
	return (
		<fieldset className={styles.faces} data-captain-faces="" disabled={disabled} ref={zone}>
			<legend id={legend}>{t("face")}</legend>
			<SegmentedControl.Root
				aria-label={t("faceSets")}
				className={styles.sets}
				density="compact"
				// A press on the set shown would clear it: one always shows.
				onValueChange={([next]) => next !== undefined && setSet(next)}
				value={[set]}
			>
				{SETS.map((each) => (
					<SegmentedControl.Item data-captain-face-set={each} key={each} value={each}>
						{each === "animals" ? t("animals") : t("pack", each)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			<div aria-labelledby={legend} className={styles.choices} onKeyDown={move} ref={group} role="radiogroup">
				{faces.map(({ face, name }, index) => (
					// biome-ignore lint/a11y/useSemanticElements: an input would pick, and so save, at each arrow
					<button
						aria-checked={face === value}
						aria-label={name}
						className={styles.pick}
						key={face}
						// The library names its avatars in English.
						lang={avatarOf(face) === undefined ? undefined : "en"}
						onClick={() => pick(face)}
						role="radio"
						tabIndex={index === stop ? 0 : -1}
						title={name}
						type="button"
					>
						<img alt="" draggable={false} src={faceUrl(face, "")} />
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
			<Text className={styles.hint}>{t("pasteOrDrop")}</Text>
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
			{trouble === undefined ? null : <ErrorLine text={t(trouble)} />}
			{dragged === undefined ? null : (
				<div aria-hidden="true" className={styles.drop} data-captain-drop={dragged}>
					<UploadFileIcon />
					{t("dropHere")}
				</div>
			)}
		</fieldset>
	);
}
