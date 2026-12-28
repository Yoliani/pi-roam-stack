// A plugin's card in the Inbox. It shows what Secrets noted of the ask, never the request's own input: any plugin can
// raise a request that names another. Allowed first, answered then, as the agents' card saves first.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import type { PluginKeyRequest } from "./contract.ts";
import { messages } from "./messages.ts";
import { type KeyRow, OwnKeys, type PluginAsk, type Scope, widened } from "./own.ts";
import { usePlaceLabel, usePlaces } from "./places.tsx";
import { type HeldOwn, NO_READ, Others, usePlacesStamp, ValueForm } from "./request-card.tsx";
import styles from "./secrets.module.css";

type Props = RequestFormProps<Static<typeof PluginKeyRequest.input>, Static<typeof PluginKeyRequest.answer>>;

/** A key, and where the card said it may be used: if that changed since, nothing is allowed. */
type Said = { readonly key: string; readonly seen: Scope };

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
	const [taken, setTaken] = useState(false);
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
	/**
	 * Does `act`, which answers the key to allow and where the card said it may be used; then tells the plugin.
	 * `undefined`: a key of the name is in one of the places.
	 */
	const settle = async (act: (ctx: Context) => Promise<Said | undefined>): Promise<boolean> => {
		if (!form.canAnswer) return false;
		setTaken(false);
		const done = await action.run(async (ctx) => {
			const said = await act(ctx);
			if (said !== undefined) await plain.allow({ ...said, plugin }, ctx);
			return said !== undefined;
		});
		if (done.kind === "done" && done.value) {
			await form.answer({});
			return true;
		}
		if (done.kind === "done") setTaken(true);
		// What there is may have changed: a key saved before the permission failed, or by somebody else.
		await load();
		return false;
	};
	const { here, others, place } = standing;
	const kept = here !== null || others.length > 0;
	const extend = ({ key, scope }: KeyRow) =>
		settle(async (ctx) =>
			(await plain.extend({ key, seen: scope, place }, ctx)).kind === "saved"
				? { key, seen: widened(scope, place) }
				: undefined,
		);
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
							onClick={() => void settle(async () => ({ key: here.key, seen: here.scope }))}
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
						onAllow={(row) => void extend(row)}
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
					onSave={(value, scope) =>
						settle(async (ctx) => {
							const saved = await plain.add({ name, value, about: form.why.trim(), scope }, ctx);
							return saved.kind === "saved" ? { key: saved.key, seen: scope } : undefined;
						})
					}
					pending={pending}
					place={place}
					places={places}
					replaces={null}
				/>
			)}
			<ErrorLine text={taken ? t("askTaken", name) : action.error} />
		</Stack>
	);
}
