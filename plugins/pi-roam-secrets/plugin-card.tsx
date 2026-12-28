// A plugin's card in the Inbox. It shows what Secrets noted of the ask, never the request's own input: any plugin can
// raise a request that names another. Allowed first, answered then, as the agents' card saves first.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import type { PluginKeyRequest } from "./contract.ts";
import { messages } from "./messages.ts";
import { OwnKeys, type PluginAsk, type Saved } from "./own.ts";
import { usePlaceLabel, usePlaces } from "./places.tsx";
import { type HeldOwn, NO_READ, Others, usePlacesStamp, ValueForm } from "./request-card.tsx";
import styles from "./secrets.module.css";

type Props = RequestFormProps<Static<typeof PluginKeyRequest.input>, Static<typeof PluginKeyRequest.answer>>;

export function PluginRequestLine({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return t("pluginAsk", input.plugin, input.name);
}

export function PluginRequestForm(form: Props) {
	const { t } = useMessages(messages);
	const answering = form.canAnswer || form.refreshing;
	const hold = useHeld(OwnKeys, answering ? {} : undefined, NO_READ);
	if (form.status === "resolved")
		return (
			<Text className={styles.muted} data-secrets-done="">
				{t("pluginDone")}
			</Text>
		);
	if (!answering || hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <ErrorLine text={hold.kind === "failed" ? hold.error : t("askOwner")} />;
	return (
		<div data-secrets-plugin-request="" hidden={form.refreshing} inert={form.refreshing || form.pending}>
			<Ask form={form} held={hold.held} />
		</div>
	);
}

function Ask({ form, held }: { readonly form: Props; readonly held: HeldOwn }) {
	const { t } = useMessages(messages);
	const { overlap, error: unread } = useAction(held);
	const action = useAction(held);
	const { plain } = held;
	const [asked, setAsked] = useState<PluginAsk | null>();
	const load = useCallback(async () => {
		const read = await overlap((ctx) => plain.asked({ ask: form.input.ask }, ctx));
		if (read.kind === "done") setAsked(read.value);
	}, [overlap, plain, form.input.ask]);
	const { places, error: unplaced } = usePlaces();
	const label = usePlaceLabel(places);
	const stamp = usePlacesStamp(places, form.workspace);
	const [refused, setRefused] = useState<"taken" | "changed">();
	/** What was typed stays, whatever the card turns out to be about after a refusal. */
	const [value, setValue] = useState("");
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again when a place it speaks of changed.
	useEffect(() => void load(), [load, stamp]);
	if (asked === undefined || places === undefined) return <ErrorLine text={unread ?? unplaced} />;

	const pending = action.pending || form.pending;
	const decline = (
		<Button disabled={pending} hierarchy="tertiary" onClick={() => void form.decline()}>
			{t("askDecline")}
		</Button>
	);
	// The card's own line names the plugin too, from the request's input: what doesn't fit isn't answered with a yes.
	if (asked === null || asked.plugin !== form.input.plugin || asked.name !== form.input.name)
		return (
			<>
				<Text data-secrets-plugin-unknown="">{t("pluginUnknown")}</Text>
				<div className={styles.ends}>{decline}</div>
			</>
		);
	const { plugin, title, name, standing } = asked;
	/** Does `act`, one call that does all the card says or nothing; then tells the plugin. */
	const settle = async (act: (ctx: Context) => Promise<Saved>): Promise<void> => {
		if (!form.canAnswer) return;
		setRefused(undefined);
		const done = await action.run(act);
		if (done.kind === "done" && done.value.kind === "saved") {
			setValue("");
			await form.answer({});
			return;
		}
		if (done.kind === "done" && done.value.kind !== "saved") setRefused(done.value.kind);
		// What there is may have changed: it says how that is now.
		await load();
	};
	const { others, place } = standing;
	const here = value === "" ? standing.here : null;
	const kept = value === "" && (here !== null || others.length > 0);
	return (
		<Stack align="stretch" gap={form.compact ? "small" : "medium"}>
			<Text className={styles.muted} data-secrets-plugin-line="">
				{kept ? t("pluginAskLine", title) : t("pluginAskSave", title)}
				{here === null ? ` ${t("pluginAgents")}` : ""}
			</Text>
			{here !== null ? (
				<>
					{/* The permission holds wherever the key applies, not only where the plugin asks. */}
					<Text data-secrets-plugin-where="">
						{here.scope.kind === "everywhere"
							? t("pluginAppliesAll")
							: t("pluginApplies", here.scope.places.map(label).join(", "))}
					</Text>
					<div className={styles.ends}>
						{decline}
						<Button
							data-secrets-plugin-allow=""
							onClick={() => void settle((ctx) => plain.extend({ key: here.key, rev: here.rev, plugin }, ctx))}
							pending={pending}
						>
							{here.scope.kind === "everywhere"
								? t("askAllowAll")
								: t(
										"pluginAllowIn",
										here.scope.places.length === 1
											? label(here.scope.places[0]!)
											: t("placesCount", here.scope.places.length),
									)}
						</Button>
					</div>
				</>
			) : kept ? (
				<>
					<Others
						name={name}
						noProject={t("pluginNoProject")}
						onAllow={({ key, rev }) => void settle((ctx) => plain.extend({ key, rev, place, plugin }, ctx))}
						pending={pending}
						places={places}
						standing={standing}
					/>
					<div className={styles.ends}>{decline}</div>
				</>
			) : (
				<ValueForm
					compact={form.compact}
					decline={decline}
					name={name}
					noProject={t("pluginNoPlace")}
					onSave={(scope) =>
						settle((ctx) => plain.add({ name, value, about: form.why.trim(), scope, plugin }, ctx))
					}
					onType={setValue}
					pending={pending}
					place={place}
					places={places}
					replaces={null}
					value={value}
				/>
			)}
			<ErrorLine
				text={refused === "taken" ? t("askTaken", name) : refused === "changed" ? t("keyChanged") : action.error}
			/>
		</Stack>
	);
}
