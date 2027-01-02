// A project's icon and colour: a preview as the sidebar draws it, the colours, an emoji or letters, and the icons with a
// search. Each choice is kept and shown at once, for every machine the project is on. Opened from the project's menu.

import { Button, Field, Input, Text } from "@earendil-works/elanor-react";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { CloseIcon, ErrorLine, SearchField, SheetFrame, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { ICON_WORDS } from "./icon-words.ts";
import { ICON_NAMES, iconNamed } from "./icons.tsx";
import { useKnown } from "./known.ts";
import styles from "./look-sheet.module.css";
import { descriptionsNow, looksNow, useDescription, useKeepDescriptions, useKeepLooks, useLook } from "./look-store.ts";
import {
	DESCRIPTION_MAX,
	drawnOf,
	iconOfText,
	type Look,
	lookOf,
	NO_LOOK,
	TINTS,
	tintOf,
	withDescription,
	withLook,
} from "./looks.ts";
import { messages } from "./messages.ts";
import { web } from "./open.ts";
import { LookIcon } from "./project-icon.tsx";
import { Tiled } from "./tiled.ts";

export const ProjectLook = web.modalRoute("project-look");
export const openLook = (id: string) => openModalRoute(ProjectLook, [id]);

export function LookSheet({ route, close }: ModalRouteProps<string>) {
	const { t } = useMessages(messages);
	const { projects } = useKnown();
	const group = projects.find((each) => each.some(({ id }) => id === route.value));
	const [first] = group ?? [];
	return (
		<SheetFrame onClose={close} title={first === undefined ? t("look") : t("lookOf", first.name)}>
			{group === undefined ? (
				<Text>{t("notFound")}</Text>
			) : (
				<Choices ids={group.map(({ id }) => id)} key={route.value} name={group[0]!.name} />
			)}
		</SheetFrame>
	);
}

function Choices({ ids, name }: { readonly ids: readonly string[]; readonly name: string }) {
	const { t } = useMessages(messages);
	const look = useLook(ids[0]) ?? NO_LOOK;
	const description = useDescription(ids[0]);
	const { keep, error } = useKeepLooks();
	// Over what stands at the press, not what was last drawn: two quick presses count both.
	const change = (part: Partial<Look>) => {
		const now = looksNow();
		void keep(withLook(now, ids, { ...(lookOf(now, ids) ?? NO_LOOK), ...part }));
	};
	const isNone = look.icon === "" && look.color === "";
	return (
		<div className={styles.sheet}>
			<div className={styles.head}>
				<span className={styles.preview} data-look-preview="">
					<Tiled value>
						<LookIcon look={look} />
					</Tiled>
					<span className={styles.said}>
						<span className={styles.name}>{name}</span>
						{description === undefined ? null : <span className={styles.about}>{description}</span>}
					</span>
				</span>
				<Button
					density="compact"
					disabled={isNone}
					hierarchy="tertiary"
					onClick={() => void keep(withLook(looksNow(), ids, NO_LOOK))}
				>
					{t("reset")}
				</Button>
			</div>
			<Text className={styles.quiet}>{t("forYou")}</Text>
			<Described ids={ids} />
			<Group title={t("color")}>
				<Radios label={t("color")} className={styles.colors} value={tintOf(look.color) ?? ""}>
					{["" as const, ...TINTS].map((tint) => ({
						value: tint,
						label: tint === "" ? t("noColor") : t("tint", tint),
						className: styles.color,
						tint,
						onPick: () => change({ color: tint }),
						draw: tint === "" ? <CloseIcon /> : null,
					}))}
				</Radios>
			</Group>
			<Typed onPick={(icon) => change({ icon })} text={textOf(look)} />
			<Icons look={look} onPick={(icon) => change({ icon })} />
			<ErrorLine text={error} />
		</div>
	);
}

/** What the project is for, as the person writes it: kept as it is typed, and shown under the row's name. */
function Described({ ids }: { readonly ids: readonly string[] }) {
	const { t } = useMessages(messages);
	const kept = useDescription(ids[0]) ?? "";
	const { keep, error } = useKeepDescriptions();
	const [typed, setTyped] = useState(kept);
	const [last, setLast] = useState(kept);
	// Changed elsewhere: the field says what stands now, but not over what is being typed.
	if (kept !== last) {
		setLast(kept);
		if (typed.trim() !== kept) setTyped(kept);
	}
	return (
		<Field.Root className={styles.written}>
			<Field.Label className={styles.heading}>{t("description")}</Field.Label>
			<Input
				autoComplete="off"
				className={styles.text}
				data-look-description=""
				maxLength={DESCRIPTION_MAX}
				onValueChange={(next: string) => {
					setTyped(next);
					if (next.trim() !== kept) void keep(withDescription(descriptionsNow(), ids, next.trim()));
				}}
				value={typed}
			/>
			<Field.Description className={styles.quiet}>{t("descriptionHint")}</Field.Description>
			<ErrorLine text={error} />
		</Field.Root>
	);
}

/** Its emoji or letters; `""` with an icon or none. */
function textOf({ icon }: Look): string {
	const drawn = drawnOf(icon);
	return drawn === undefined || drawn.kind === "icon" ? "" : drawn.text;
}

function Icons({ look, onPick }: { readonly look: Look; readonly onPick: (icon: string) => void }) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	// Words in the reader's language and in English, in the order of the set: near matches only.
	const found = ICON_NAMES.filter((each) =>
		[t("iconWords", each), ICON_WORDS.en[each]].some((words) => rankLabel(query, words) >= 50 || query.trim() === ""),
	);
	const folder = { value: "", label: t("folder"), draw: <LookIcon look={undefined} />, onPick: () => onPick("") };
	const icons = found.map((each) => {
		const Icon = iconNamed(each)!;
		return {
			value: `icon:${each}`,
			label: t("iconWords", each).split("|")[0]!,
			draw: <Icon />,
			onPick: () => onPick(`icon:${each}`),
		};
	});
	return (
		<Group title={t("icon")}>
			<SearchField
				clearLabel={t("clear")}
				data={{ "data-look-search": "" }}
				onChange={setQuery}
				placeholder={t("findIcon")}
				value={query}
			/>
			{found.length === 0 ? (
				<Text className={styles.quiet}>{t("noIcon", query.trim())}</Text>
			) : (
				<Radios className={styles.icons} label={t("icon")} value={look.icon}>
					{(query.trim() === "" ? [folder, ...icons] : icons).map((each) => ({ ...each, className: styles.icon }))}
				</Radios>
			)}
		</Group>
	);
}

/** The field for an emoji or letters: what it means is taken as it is typed, the last emoji of several. */
function Typed({ text, onPick }: { readonly text: string; readonly onPick: (icon: string) => void }) {
	const { t } = useMessages(messages);
	const [typed, setTyped] = useState(text);
	const [last, setLast] = useState(text);
	// Another icon chosen, or the choice taken back: the field says what stands now, but not over what is being typed.
	if (text !== last) {
		setLast(text);
		if (textOf({ icon: iconOfText(typed), color: "" }) !== text) setTyped(text);
	}
	const isNothing = typed.trim() !== "" && iconOfText(typed) === "";
	return (
		<Field.Root className={styles.typed} invalid={isNothing}>
			<Field.Label className={styles.heading}>{t("text")}</Field.Label>
			<Input
				autoComplete="off"
				className={styles.text}
				data-look-text=""
				maxLength={40}
				onValueChange={(next: string) => {
					const icon = iconOfText(next);
					const shown = drawnOf(icon);
					setTyped(shown === undefined || shown.kind === "icon" ? next : shown.text);
					if (icon !== "") onPick(icon);
					else if (next.trim() === "" && text !== "") onPick("");
				}}
				value={typed}
			/>
			<Field.Description className={styles.quiet}>{isNothing ? t("noText") : t("textHint")}</Field.Description>
		</Field.Root>
	);
}

function Group({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className={styles.group}>
			<h3 className={styles.heading}>{title}</h3>
			{children}
		</section>
	);
}

type Choice = {
	readonly value: string;
	readonly label: string;
	readonly className: string | undefined;
	readonly tint?: string;
	readonly draw: ReactNode;
	readonly onPick: () => void;
};

/**
 * One choice among many as a grid with one tab stop: the arrows move in it, up and down by its rows. They don't pick, as
 * a pick is kept at once.
 */
function Radios({
	label,
	value,
	className,
	children,
}: {
	readonly label: string;
	readonly value: string;
	readonly className: string | undefined;
	readonly children: readonly Choice[];
}) {
	const group = useRef<HTMLDivElement>(null);
	const id = useId();
	const stop = Math.max(
		0,
		children.findIndex((each) => each.value === value),
	);
	const move = (event: KeyboardEvent) => {
		const all = [...(group.current?.querySelectorAll("button") ?? [])];
		const at = all.indexOf(document.activeElement as HTMLButtonElement);
		if (at < 0) return;
		const row = all.filter(({ offsetTop }) => offsetTop === all[0]?.offsetTop).length;
		const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row };
		const to =
			event.key === "Home"
				? 0
				: event.key === "End"
					? all.length - 1
					: event.key in steps
						? at + steps[event.key]!
						: -1;
		if (to < 0 && !(event.key in steps)) return;
		event.preventDefault();
		all[to]?.focus();
	};
	return (
		<div aria-label={label} className={className} id={id} onKeyDown={move} ref={group} role="radiogroup">
			{children.map((each, index) => (
				// biome-ignore lint/a11y/useSemanticElements: an input would pick, and so keep, at each arrow
				<button
					aria-checked={each.value === value}
					aria-label={each.label}
					className={each.className}
					data-project-tint={each.tint === "" ? undefined : each.tint}
					key={each.value}
					onClick={each.onPick}
					role="radio"
					tabIndex={index === stop ? 0 : -1}
					title={each.label}
					type="button"
				>
					{each.draw}
				</button>
			))}
		</div>
	);
}
