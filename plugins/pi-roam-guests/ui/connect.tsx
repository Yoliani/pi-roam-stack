// The four steps from a Grok Bot to a guest: a public address, a key, the routine's webhook, and a test that says which
// of them fails. A key is on the page once, right after it was made; the webhook's address and key never are.

import {
	ActionRow,
	CheckIcon,
	ErrorLine,
	InputRow,
	KeyIcon,
	LinkIcon,
	RefreshIcon,
	RowHeading,
	RowList,
	RowNote,
	TextRow,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { Step } from "../contract.ts";
import { messages } from "../messages.ts";
import type { GuestSettingsProps } from "./settings.tsx";

type Held = GuestSettingsProps["held"];
type Props = {
	readonly held: Held;
	readonly data: Held["data"];
	readonly configure: NonNullable<Held["can"]["configure"]>;
};

export function Connect(props: Props) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowHeading>{t("connect")}</RowHeading>
			<Address {...props} />
			<Key {...props} />
			<Routine {...props} />
			<Test {...props} />
		</>
	);
}

function Address({ held, data, configure }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { address = "", port = 0, door } = data;
	const [typed, setTyped] = useState<string>();
	const [typedPort, setTypedPort] = useState<string>();
	const newPort = Number(typedPort ?? port);
	const fits = Number.isInteger(newPort) && newPort >= 1024 && newPort <= 65_535;
	const changed = (typed !== undefined && typed !== address) || newPort !== port;
	const save = () =>
		action.run(async (ctx) => {
			if (newPort !== port) await configure.setPort({ port: newPort }, ctx);
			if (typed !== undefined) await configure.setAddress({ address: typed }, ctx);
			setTyped(undefined);
			setTypedPort(undefined);
		});
	return (
		<Part error={action.error} title={t("stepAddress")}>
			<RowNote>{t("addressNote", port)}</RowNote>
			<InputRow
				label={t("address")}
				onChange={setTyped}
				onSubmit={() => void save()}
				placeholder="https://"
				value={typed ?? address}
			/>
			<InputRow label={t("port")} onChange={setTypedPort} value={typedPort ?? String(port)} />
			{changed ? <Save disabled={!fits || action.pending} save={save} /> : null}
			<RowNote>{t(door === "open" ? "doorOpen" : door === "taken" ? "doorTaken" : "doorClosed")}</RowNote>
			{door === "taken" ? (
				<ActionRow
					disabled={action.pending}
					Icon={RefreshIcon}
					label={t("tryAgain")}
					onChoose={() => void action.run((ctx) => configure.setPort({ port }, ctx))}
				/>
			) : null}
		</Part>
	);
}

function Key({ held, data, configure }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [key, setKey] = useState("");
	const { address = "", keyed = false } = data;
	const make = () =>
		action.run(async (ctx) => {
			setKey((await configure.newKey({}, ctx)).key);
		});
	return (
		<Part error={action.error} title={t("stepKey")}>
			<RowNote>{t("keyNote")}</RowNote>
			{address === "" ? null : (
				<>
					<ValueRow label={t("serverUrl")} value={`${address}/mcp`} />
					<Copy label={t("copyUrl")} text={`${address}/mcp`} />
				</>
			)}
			<ValueRow label={t("header")} value="Authorization" />
			{key === "" ? null : (
				<>
					<TextRow data={{ "data-guest-key": "" }} empty="" text={`Bearer ${key}`} whole />
					<RowNote>{t("keyOnce")}</RowNote>
					<Copy key={key} label={t("copyHeader")} text={`Bearer ${key}`} />
				</>
			)}
			<ActionRow
				disabled={action.pending}
				Icon={KeyIcon}
				label={t(keyed ? "replaceKey" : "makeKey")}
				onChoose={() => void make()}
			/>
			{keyed ? <RowNote>{t("replaceNote")}</RowNote> : null}
		</Part>
	);
}

function Routine({ held, data, configure }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [url, setUrl] = useState("");
	const [key, setKey] = useState("");
	const { handle = "", hooked = false } = data;
	const ask = t("routineAsk", handle);
	const placeholder = hooked ? { placeholder: t("saved") } : {};
	const save = () =>
		action.run(async (ctx) => {
			await configure.setHook({ url, key }, ctx);
			setUrl("");
			setKey("");
		});
	return (
		<Part error={action.error} title={t("stepRoutine")}>
			<RowNote>{t("routineNote")}</RowNote>
			<TextRow empty="" text={ask} whole />
			<Copy label={t("copyAsk")} text={ask} />
			<InputRow label={t("hookUrl")} onChange={setUrl} secret value={url} {...placeholder} />
			<InputRow label={t("hookKey")} onChange={setKey} secret value={key} {...placeholder} />
			{url === "" && key === "" ? null : <Save disabled={url === "" || key === "" || action.pending} save={save} />}
		</Part>
	);
}

function Test({ held, data, configure }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { test } = data;
	const words = ({ state, why }: Step, running: "running" | "runningKey") =>
		state === "failed" ? t(`why${why}`) : t(state === "running" ? running : state);
	const busy = test != null && Object.values(test).some(({ state }) => state === "running");
	return (
		<Part error={action.error} title={t("stepTest")}>
			<RowNote>{t("testNote")}</RowNote>
			{test == null ? null : (
				<>
					<Result label={t("testAddress")} step={test.address} words={words(test.address, "running")} />
					<Result label={t("testWake")} step={test.wake} words={words(test.wake, "running")} />
					<Result label={t("testKey")} step={test.key} words={words(test.key, "runningKey")} />
				</>
			)}
			<ActionRow
				disabled={action.pending || busy}
				Icon={RefreshIcon}
				label={t("test")}
				onChoose={() => void action.run((ctx) => configure.runTest({}, ctx))}
			/>
		</Part>
	);
}

const Result = ({ label, step, words }: { readonly label: string; readonly step: Step; readonly words: string }) => (
	<ValueRow
		data={{ "data-guest-step": step.state }}
		label={label}
		{...(step.state === "failed" ? { description: words, value: "✕" } : { value: words })}
	/>
);

function Part({
	title,
	error,
	children,
}: {
	readonly title: string;
	readonly error: string | undefined;
	readonly children: ReactNode;
}) {
	return (
		<>
			<RowHeading>{title}</RowHeading>
			<RowList>{children}</RowList>
			<ErrorLine text={error} />
		</>
	);
}

function Save({ disabled, save }: { readonly disabled: boolean; readonly save: () => Promise<unknown> }) {
	const { t } = useMessages(messages);
	return <ActionRow disabled={disabled} Icon={CheckIcon} label={t("save")} onChoose={() => void save()} />;
}

function Copy({ label, text }: { readonly label: string; readonly text: string }) {
	const { t } = useMessages(messages);
	const [copied, setCopied] = useState(false);
	const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(true));
	return (
		<ActionRow
			Icon={copied ? CheckIcon : LinkIcon}
			label={copied ? t("copied") : label}
			onChoose={() => void copy()}
		/>
	);
}
