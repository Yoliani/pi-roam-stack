// The secrets on the page: the owner's list, from the sidebar, ⌘K and Settings; an agent's card for a key; how a command run
// with keys reads in the chat; and the agents' tools' switches.

import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	type Command,
	command,
	KeyIcon,
	PiSettings,
	pageHold,
	requestForm,
	useCommand,
	useMe,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { type CardCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { KeyRequest, PluginKeyRequest, SecretsToolsKind, SWITCHES } from "./contract.ts";
import { SecretsSheet } from "./key-list.tsx";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";
import { PluginRequestForm, PluginRequestLine } from "./plugin-card.tsx";
import { KeyRequestForm, KeyRequestLine } from "./request-card.tsx";
import styles from "./secrets.module.css";

/** The list over any page, and over Settings: two sheets, so opening one never opens the other. */
const SHEET = secretsPlugin.id("list");
const SETTINGS_SHEET = secretsPlugin.id("settings-list");

const OpenSecrets: Command = {
	id: secretsPlugin.id("open"),
	title: messages.message("openSecrets"),
	searchTerms: [messages.message("searchTerms")],
	icon: KeyIcon,
};

export default defineFacet((_host, self) => {
	command(self, OpenSecrets);
	pageHold(self, SecretsHold);
	self.contribute(PiSettings, [{ slot: "this-pi", part: secretsPlugin.id("list"), order: 20, component: SecretsRow }]);
	requestForm(self, KeyRequest, KeyRequestForm, {
		title: messages.message("request"),
		icon: KeyIcon,
		description: KeyRequestLine,
		keepDraft: true,
	});
	requestForm(self, PluginKeyRequest, PluginRequestForm, {
		title: messages.message("request"),
		icon: KeyIcon,
		description: PluginRequestLine,
		keepDraft: true,
	});
	self.contribute(CodingRailSections, [
		// Below the places (50), right above Archive (90): opened now and then, not worked in.
		{ slot: "body", part: secretsPlugin.id("rail"), order: 85, component: SecretsRail },
	]);
	toolCard(self, agentTool(SecretsToolsKind.name, "run"), {
		describe: (call) => ({
			kind: "command",
			verb: messages.message("ran", commandOf(call)),
			object: commandOf(call),
		}),
		running: (call) => ({
			kind: "command",
			verb: messages.message("running", commandOf(call)),
			object: commandOf(call),
		}),
		description: (call) => messages.message("ranWith", keysOf(call)),
	});
	switchesPage(self, SecretsToolsKind, {
		makeRow: CheckRow,
		title: messages.message("secrets"),
		icon: KeyIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			list: { label: messages.message("toolList") },
			request: { label: messages.message("toolRequest") },
			run: { label: messages.message("toolRun"), line: messages.message("toolRunLine") },
		},
	});
	self.contribute(Translations, messages.translations);
});

const commandOf = ({ args }: CardCall): string =>
	args.kind === "object" && typeof args.value.command === "string" ? args.value.command : "";

const keysOf = ({ args }: CardCall): string =>
	args.kind === "object" && Array.isArray(args.value.keys) ? args.value.keys.map(String).join(", ") : "";

/** Whether the page is the owner's. The server asks again at every call. */
function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** ⌘K's Secrets, on every page of the owner's: the list opens over the page, which stays as it is. */
function SecretsHold() {
	const owner = useOwner();
	const sheet = useSheet();
	useCommand(OpenSecrets, owner ? () => sheet.open(SHEET) : undefined);
	return owner && sheet.isOpen(SHEET) ? <SecretsSheet onClose={sheet.close} /> : null;
}

/** The sidebar's row: the list opens over the page, which stays as it is. */
function SecretsRail() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const sheet = useSheet();
	if (!owner) return null;
	return (
		<>
			<button
				aria-haspopup="dialog"
				className={styles.rail}
				data-secrets-rail=""
				onClick={() => sheet.open(SHEET)}
				type="button"
			>
				<KeyIcon />
				<span>{t("secrets")}</span>
			</button>
			{sheet.isOpen(SHEET) ? <SecretsSheet onClose={sheet.close} /> : null}
		</>
	);
}

/** The same list from Settings, under This Pi. */
function SecretsRow() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const sheet = useSheet();
	if (!owner) return null;
	return (
		<>
			<ValueRow
				data={{ "data-secrets-setting": "" }}
				Icon={KeyIcon}
				label={t("secrets")}
				onChoose={() => sheet.open(SETTINGS_SHEET)}
			/>
			{sheet.isOpen(SETTINGS_SHEET) ? <SecretsSheet onClose={sheet.close} /> : null}
		</>
	);
}
