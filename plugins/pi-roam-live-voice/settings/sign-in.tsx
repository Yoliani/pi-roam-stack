// Whether the sign-ins the settings need are there, and Pi's own sign-in where one is missing. A finished one becomes a
// model provider of Pi's, as + New makes it: nothing is kept here, and the credential never reaches the page.
import { idOf, mayMake, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { BUILT_IN_PROVIDERS, builtInKindOf, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	KeyIcon,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useHeldEach,
	useLinks,
	useMakeIn,
	useMessages,
	useThings,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { useMemo, useState } from "react";
import type { VoiceMode } from "../contract.ts";
import { settingsMessages as messages } from "../messages.ts";
import type { VoiceSettings } from "../settings.ts";
import { connection, type NeededSignIn, neededSignIns } from "../sign-in.ts";
import styles from "./sign-in.module.css";

type Place = {
	/** Where the settings are seen from: a sign-in is made here. */
	workspace: WorkspaceId;
	/** They live elsewhere, and so should the sign-in. */
	readOnly: boolean;
};

export function SignIns({ settings, ...place }: Place & { settings: VoiceSettings }) {
	return (
		<div className={styles.signIns}>
			{neededSignIns(settings).map(({ signIn, uses }) => (
				<SignIn key={`${signIn.provider}/${signIn.method}/${signIn.name}`} signIn={signIn} uses={uses} {...place} />
			))}
		</div>
	);
}

const titles = {
	"openai-codex": { oauth: "codexLogin", api_key: "codexLogin" },
	openai: { oauth: "openaiKey", api_key: "openaiKey" },
	xai: { oauth: "xaiLogin", api_key: "xaiKey" },
	google: { oauth: "googleKey", api_key: "googleKey" },
} as const;
const usedFor = { both: "forBoth", call: "forCalls", dictation: "forDictation" } as const;

function SignIn({ signIn, uses, workspace, readOnly }: Place & { signIn: NeededSignIn; uses: "both" | VoiceMode }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const found = useSignIn(signIn, workspace);
	if (found.kind === "failed") return <ErrorLine text={found.error} />;
	const row = { label: t(titles[signIn.provider][signIn.method]), description: t(usedFor[uses]), Icon: KeyIcon };
	if (found.kind === "loading" || found.kind === "missing")
		return (
			<>
				<RowList>
					<ValueRow {...row} value={t(found.kind === "loading" ? "checking" : "notConnected")} />
				</RowList>
				{found.kind === "missing" &&
					(readOnly ? (
						<RowNote>{t("signInAbove")}</RowNote>
					) : (
						<NewSignIn signIn={signIn} workspace={workspace} title={row.label} />
					))}
			</>
		);
	const { kind, name, thing, from } = found;
	return (
		<>
			<RowList>
				<ValueRow
					{...row}
					value={kind === "connected" ? t("connected", name) : t(kind === "again" ? "signInAgain" : "notShared")}
					href={links.href({ kind: "thing", workspace: from ?? workspace, thing }, { kind: "settings" })}
				/>
			</RowList>
			{kind !== "connected" && <RowNote>{t(kind === "again" ? "againNote" : "notSharedNote", name)}</RowNote>}
		</>
	);
}

const INFO = ["info"] as const;
const REACH = ["complete", "providers"] as const;

/** The model provider agents in `workspace` would use for `signIn`, or what keeps them from it. */
function useSignIn(signIn: NeededSignIn, workspace: WorkspaceId) {
	const Kind = builtInKind(signIn);
	const place = useWorkspace(workspace, INFO);
	const agents =
		place.kind === "ready" ? (place.held.data.info.kind === SessionWorkspace.name ? "own" : "new") : undefined;
	const reach = useHeld(SessionModels, agents && { workspace, agents }, REACH);
	const list = useThings(workspace, { kind: Kind });
	const rows = useMemo(
		() => (list.kind === "ready" ? list.rows.filter((row) => row.available && row.letIn && !row.hidden) : []),
		[list],
	);
	const params = useMemo(
		() =>
			rows.flatMap((row) => {
				const thing = idOf(Kind, row);
				return thing ? [{ workspace, thing }] : [];
			}),
		[rows, Kind, workspace],
	);
	const holds = useHeldEach(Kind.contract, params, INFO);
	const failed = [place, reach, list, ...holds].find((hold) => hold.kind === "failed");
	if (failed) return { kind: "failed", error: failed.error } as const;
	if (reach.kind !== "ready" || list.kind !== "ready" || holds.some(({ kind }) => kind === "loading"))
		return { kind: "loading" } as const;
	const { complete, providers } = reach.held.data;
	const signIns = rows.flatMap((row, at) => {
		const hold = holds[at];
		return hold?.kind === "ready" ? [{ ...row, info: hold.held.data.info }] : [];
	});
	return connection(signIn, signIns, { complete, providers });
}

function builtInKind({ provider }: NeededSignIn) {
	const Kind = builtInKindOf(provider);
	if (!Kind) throw new Error(`Pi has no model provider ${provider}`);
	return Kind;
}

/** Pi's own sign-in, and the model provider it makes in `workspace`. */
function NewSignIn({ signIn, workspace, title }: { signIn: NeededSignIn; workspace: WorkspaceId; title: string }) {
	const { t } = useMessages(messages);
	const Kind = builtInKind(signIn);
	const place = useWorkspace(workspace, []);
	const makes = useWatch(place.kind === "ready" ? place.held.can.present?.makes : undefined);
	const makeIn = useMakeIn();
	const action = useAction();
	// A sign-in that made nothing is used up: the form starts over.
	const [round, setRound] = useState(0);
	const providerName = BUILT_IN_PROVIDERS.find(({ providerType }) => providerType === signIn.provider)?.name ?? title;
	if (!makes) return null;
	if (!mayMake(makes, Kind)) return <RowNote>{t("mayNotSignIn", providerName)}</RowNote>;
	async function make(attempt: AttemptId) {
		const name = signIn.name ?? providerName;
		const result = await action.run((ctx) => makeIn(workspace, Kind, { name, input: { attempt } }, ctx));
		if (result.kind !== "done") setRound((now) => now + 1);
	}
	return (
		<div inert={action.pending}>
			{signIn.name && <RowNote>{t("willBeNamed", signIn.name)}</RowNote>}
			<SignInResume value="started-here">
				<SignInForm
					key={round}
					flow={flowOf(Kind)}
					methods={[signIn.method]}
					name={providerName}
					label={t(signIn.method === "oauth" ? "signInTo" : "addKey", providerName)}
					press="row"
					Icon={KeyIcon}
					onDone={(attempt) => void make(attempt)}
				/>
			</SignInResume>
			{action.error && <ErrorLine text={action.error} />}
		</div>
	);
}
