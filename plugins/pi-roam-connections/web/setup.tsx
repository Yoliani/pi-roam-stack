// The one-time setup: the person makes a client at Google and gives Pi its file. The file is read here only to say at
// once when it is the wrong one; it goes to Pi's Secrets through the sign-in's own secret question.
import { Button, Stack } from "@earendil-works/elanor-react";
import { CheckIcon, ErrorLine, KeyIcon, OpenInNewIcon, RowSheet, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { type ClientProblem, readClient } from "../client.ts";
import { messages } from "../messages.ts";
import { PROVIDER_TITLES, type ProviderId } from "../services.ts";
import styles from "./styles.module.css";

const APIS =
	"https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com,gmailmcp.googleapis.com,drive.googleapis.com,drivemcp.googleapis.com";
const NEW_CLIENT = "https://console.cloud.google.com/auth/clients/create";

export function Setup({
	onClose,
	onReady,
	provider,
}: {
	readonly onClose: () => void;
	/** Called in the press, with the file's text. */
	readonly onReady: (file: string) => void;
	readonly provider: ProviderId;
}) {
	const { t } = useMessages(messages);
	const input = useRef<HTMLInputElement>(null);
	const [file, setFile] = useState<string>();
	const [problem, setProblem] = useState<ClientProblem>();
	const take = (text: string) => {
		const client = readClient(text);
		setProblem(typeof client === "string" ? client : undefined);
		setFile(typeof client === "string" ? undefined : text);
	};
	const link = (href: string, label: string) => (
		<a className={styles.link} href={href} rel="noopener noreferrer" target="_blank">
			{label} <OpenInNewIcon />
		</a>
	);
	return (
		<RowSheet Icon={KeyIcon} line={t("setupLine")} onClose={onClose} title={t("setupTitle")}>
			{({ close }) => (
				<Stack align="stretch" gap="large">
					<ol className={styles.steps}>
						<li>
							<span>{t("stepApis")}</span>
							{link(APIS, t("stepApisLink"))}
						</li>
						<li>
							<span>{t("stepClient")}</span>
							{link(NEW_CLIENT, t("stepClientLink"))}
						</li>
						<li>
							<span>{t("stepFile")}</span>
							<input
								accept=".json,application/json"
								aria-label={t("chooseFile")}
								hidden
								onChange={async (event) => {
									const field = event.currentTarget;
									const chosen = field.files?.[0];
									if (chosen) take(chosen.size > 20_000 ? "" : await chosen.text());
									// The same file can be chosen again.
									field.value = "";
								}}
								ref={input}
								type="file"
							/>
							{file ? (
								<output className={styles.read}>
									<CheckIcon /> {t("fileRead")}
								</output>
							) : (
								<div className={styles.give}>
									<Button hierarchy="secondary" onClick={() => input.current?.click()}>
										{t("chooseFile")}
									</Button>
									{/* Never holds what was pasted: a client file has a secret in it. */}
									<input
										aria-label={t("pasteFile")}
										autoComplete="off"
										className={styles.field}
										onChange={() => {}}
										onPaste={(event) => {
											event.preventDefault();
											take(event.clipboardData.getData("text"));
										}}
										placeholder={t("pasteFile")}
										value=""
									/>
								</div>
							)}
							{problem ? <ErrorLine text={t(problem)} /> : null}
						</li>
					</ol>
					<div className={styles.actions}>
						<Button hierarchy="tertiary" onClick={close}>
							{t("cancel")}
						</Button>
						<Button
							disabled={!file}
							hierarchy="primary"
							onClick={() => {
								if (file) onReady(file);
								close();
							}}
						>
							{t("toProvider", PROVIDER_TITLES[provider])}
						</Button>
					</div>
				</Stack>
			)}
		</RowSheet>
	);
}
