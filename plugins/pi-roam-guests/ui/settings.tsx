// A guest's settings: who it is, the four steps that connect it, and what more it may do.

import { Stack } from "@earendil-works/elanor-react";
import {
	ActionRow,
	CheckIcon,
	EditIcon,
	ErrorLine,
	InputRow,
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { type GuestKind, type May, NAME } from "../contract.ts";
import { messages } from "../messages.ts";
import { Captains } from "./captains.tsx";
import { Connect } from "./connect.tsx";
import { Face, shrink } from "./face.tsx";
import styles from "./guests.module.css";

export const SETTINGS_READ = [
	"handle",
	"about",
	"face",
	"may",
	"hooked",
	"keyed",
	"address",
	"port",
	"door",
	"test",
	"writes",
	"picks",
	"lifted",
] as const;
export type GuestSettingsProps = ThingSettingsProps<typeof GuestKind, typeof SETTINGS_READ>;

export function MakeGuest({ onState, prefill }: MakeProps<{ handle: string }>) {
	const { t } = useMessages(messages);
	const [handle, setHandle] = useState(prefill?.handle ?? "");
	useMakeState(
		onState,
		() =>
			NAME.test(handle)
				? { kind: "ready", input: { handle }, name: handle }
				: { kind: "missing", line: t(handle === "" ? "nameNote" : "nameWrong") },
		[handle, t],
	);
	return (
		<RowList>
			<InputRow autoFocus description={t("nameNote")} label={t("name")} onChange={setHandle} value={handle} />
			<RowNote data={{ "data-guest-leaves": "" }}>{t("leaves")}</RowNote>
			<RowNote>{t("makeNext")}</RowNote>
		</RowList>
	);
}

const SWITCHES = [
	["along", "mayAlong", "mayAlongNote"],
	["agents", "mayAgents", "mayAgentsNote"],
	["chats", "mayChats", "mayChatsNote"],
	["start", "mayStart", "mayStartNote"],
	["inbox", "mayInbox", "mayInboxNote"],
] as const satisfies readonly (readonly [keyof May, string, string])[];

export function GuestSettings({ held, readOnly }: GuestSettingsProps) {
	const { t } = useMessages(messages);
	const { data } = held;
	const action = useAction(held);
	const configure = readOnly ? undefined : held.can.configure;
	const { may } = data;
	if (configure === undefined || may === undefined)
		return (
			<RowList>
				<ValueRow label={t("name")} value={data.handle ?? ""} />
				<ValueRow label={t("about")} value={data.about ?? ""} />
			</RowList>
		);
	return (
		<Stack align="stretch" gap="small">
			<Who held={held} />
			<RowNote data={{ "data-guest-leaves": "" }}>{t("leaves")}</RowNote>
			<Connect configure={configure} data={data} held={held} />
			<RowHeading>{t("may")}</RowHeading>
			<RowNote>{t("mayNote")}</RowNote>
			<RowList>
				{SWITCHES.map(([what, label, note]) => (
					<SwitchRow
						checked={may[what]}
						description={t(note)}
						disabled={action.pending}
						key={what}
						label={t(label)}
						onChange={(on) => void action.run((ctx) => configure.setMay({ ...may, [what]: on }, ctx))}
					/>
				))}
			</RowList>
			<RowNote>{t("mayRole")}</RowNote>
			<Captains configure={configure} data={data} held={held} />
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Its name, what it is good for and its picture. */
function Who({ held }: Pick<GuestSettingsProps, "held">) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const picker = useRef<HTMLInputElement>(null);
	const [draft, setDraft] = useState<{ handle?: string; about?: string }>({});
	const { handle = "", about = "", face = "" } = held.data;
	const configure = held.can.configure;
	const now = { handle, about, ...draft };
	const fits = NAME.test(now.handle) && now.about.length <= 80;
	const save = () =>
		action.run(async (ctx) => {
			await configure?.introduce(now, ctx);
			setDraft({});
		});
	return (
		<>
			<RowList>
				<InputRow
					label={t("name")}
					onChange={(value) => setDraft({ ...draft, handle: value })}
					value={now.handle}
				/>
				<InputRow label={t("about")} onChange={(value) => setDraft({ ...draft, about: value })} value={now.about} />
				<ActionRow
					Icon={() => (face === "" ? <EditIcon /> : <Face face={face} />)}
					label={t(face === "" ? "picture" : "pictureChange")}
					onChoose={() => picker.current?.click()}
				/>
				{now.handle !== handle || now.about !== about ? (
					<ActionRow
						disabled={!fits || action.pending}
						Icon={CheckIcon}
						label={t("save")}
						onChoose={() => void save()}
					/>
				) : null}
			</RowList>
			<input
				accept="image/*"
				className={styles.hidden}
				onChange={({ currentTarget }) => {
					const file = currentTarget.files?.[0];
					currentTarget.value = "";
					if (file !== undefined)
						void action.run(async (ctx) => configure?.introduce({ face: await shrink(file) }, ctx));
				}}
				ref={picker}
				type="file"
			/>
			{NAME.test(now.handle) ? null : <RowNote>{t("nameWrong")}</RowNote>}
			<ErrorLine text={action.error} />
		</>
	);
}
