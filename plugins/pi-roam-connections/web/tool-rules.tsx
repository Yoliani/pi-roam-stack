// What agents may do with an account: a rule per kind of action, and for an added service one for what only looks things
// up, one for the rest, and each tool's own.
import { Button, Collapsible, SegmentedControl } from "@earendil-works/elanor-react";
import { ErrorLine, ExpandMoreIcon, OpenInNewIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import type { Connection, ServiceTool } from "../contract.ts";
import { messages } from "../messages.ts";
import { decideTool, RULES, type Rule, rulesFor, type WorkingKind } from "../rules.ts";
import { type BuiltInId, kindsOf } from "../services.ts";
import type { Manage } from "./places.ts";
import styles from "./styles.module.css";

export const RULE_TEXT = { allow: "ruleAllow", ask: "ruleAsk", never: "ruleNever" } as const;

/** One action and its choice. `rule` is `undefined` where tools under it differ. */
function RuleRow({
	choices = RULES,
	line,
	name,
	of,
	onPick,
	rule,
}: {
	readonly choices?: readonly Rule[];
	readonly line?: string | undefined;
	readonly name: string;
	readonly of: Manage | undefined;
	readonly onPick: (
		rule: Rule,
		ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
	) => Promise<unknown>;
	readonly rule: Rule | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(of);
	const id = useId();
	return (
		<li className={styles.rule}>
			<span className={styles.words}>
				<span id={id}>{name}</span>
				{line ? <span className={styles.about}>{line}</span> : null}
				{action.error ? <ErrorLine text={action.error} /> : null}
			</span>
			<SegmentedControl.Root<Rule>
				aria-labelledby={id}
				disabled={!of || action.pending}
				onValueChange={([next]) => {
					if (next !== undefined) void action.run((ctx) => onPick(next, ctx));
				}}
				value={rule ? [rule] : []}
			>
				{choices.map((one) => (
					<SegmentedControl.Item key={one} value={one}>
						{t(RULE_TEXT[one])}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
		</li>
	);
}

export function BuiltInRules({
	manage,
	one: { account, rules, sends },
	onSending,
	service,
}: {
	readonly manage: Manage | undefined;
	readonly one: Connection;
	/** Goes to the provider's page for the permission to send. */
	readonly onSending: () => void;
	readonly service: BuiltInId;
}) {
	const { t } = useMessages(messages);
	const [wanted, setWanted] = useState(false);
	const names = { read: service === "gmail" ? "doRead" : "doReadFiles", draft: "doDraft", send: "doSend" } as const;
	const pick = (kind: WorkingKind) => async (rule: Rule, ctx: Parameters<Manage["setRule"]>[1]) => {
		if (kind === "send") {
			// Nothing is switched on before the person allowed it on the provider's page.
			const first = rule === "ask" && sends !== true;
			setWanted(first);
			if (first) return;
		}
		await manage?.setRule({ account, kind, rule }, ctx);
	};
	const on = rules.send === "ask";
	return (
		<>
			<ul>
				{kindsOf(service).map((kind) => (
					<RuleRow
						choices={rulesFor(kind)}
						key={kind}
						line={
							kind === "send"
								? t("sendCard")
								: kind === "read" && rules.read === "ask"
									? t(service === "gmail" ? "readEachMail" : "readEachFile")
									: undefined
						}
						name={t(names[kind])}
						of={manage}
						onPick={pick(kind)}
						rule={rules[kind] ?? "never"}
					/>
				))}
			</ul>
			{manage && sends !== true && kindsOf(service).includes("send") && (wanted || on) ? (
				<div className={styles.need}>
					<strong>{t("sendTitle")}</strong>
					{on ? <p>{t("sendMissing")}</p> : null}
					<p>{t("sendWhy")}</p>
					<div className={styles.actions}>
						{on ? null : (
							<Button hierarchy="tertiary" onClick={() => setWanted(false)}>
								{t("cancel")}
							</Button>
						)}
						<Button
							hierarchy="primary"
							onClick={() => {
								setWanted(false);
								onSending();
							}}
						>
							{t("sendAllow")} <OpenInNewIcon />
						</Button>
					</div>
				</div>
			) : null}
			<p className={styles.quiet}>
				{t("never")}: {t(service === "gmail" ? "gmailCant" : "driveCant")}
			</p>
		</>
	);
}

export function AddedRules({
	manage,
	one,
	onSending,
}: {
	readonly manage: Manage | undefined;
	readonly one: Connection;
	/** Goes to the service's page for the permission to send. */
	readonly onSending: () => void;
}) {
	const [wanted, setWanted] = useState(false);
	const { t } = useMessages(messages);
	const { account, added, service, toolRules, tools } = one;
	const reading = tools.filter(({ reads }) => reads);
	const sending = tools.filter(({ group }) => group === "send");
	const others = tools.filter(({ group, reads }) => !reads && group !== "send" && group !== "delete");
	const shown = tools.filter(({ group }) => group !== "delete");
	if (tools.length === 0) return <p className={styles.quiet}>{t("noTools")}</p>;
	const decided = (tool: ServiceTool) => decideTool({ [service]: toolRules }, service, tool);
	const row = (name: string, line: string | undefined, about: readonly ServiceTool[]) => {
		const [only, ...more] = [...new Set(about.map((tool) => decided(tool).rule))];
		return (
			<RuleRow
				choices={RULES.filter((rule) => rule !== "allow" || about.every(({ reads }) => reads))}
				key={name}
				line={more.length > 0 ? `${line} · ${t("mixed")}` : line}
				name={name}
				of={manage}
				onPick={async (rule, ctx) => {
					// Sending is a permission of its own there: first the person gives it on the service's page.
					const first = one.sends === false && rule === "ask" && about.some(({ group }) => group === "send");
					setWanted(first);
					if (first) return;
					await manage?.setToolRule({ account, tools: about.map((tool) => tool.name), rule }, ctx);
				}}
				rule={more.length > 0 ? undefined : only}
			/>
		);
	};
	return (
		<>
			<ul>
				{reading.length > 0 ? row(t("doLook"), t("toolCount", reading.length), reading) : null}
				{others.length > 0 ? row(t("doOther"), t("toolCount", others.length), others) : null}
				{sending.length > 0 ? row(t("doPublish"), t("publishLine"), sending) : null}
			</ul>
			{manage && wanted && one.sends === false ? (
				<div className={styles.need}>
					<strong>{t("publishTitle", added?.title ?? "")}</strong>
					<p>{t("publishWhy")}</p>
					<div className={styles.actions}>
						<Button hierarchy="tertiary" onClick={() => setWanted(false)}>
							{t("cancel")}
						</Button>
						<Button
							hierarchy="primary"
							onClick={() => {
								setWanted(false);
								onSending();
							}}
						>
							{t("toProvider", added?.title ?? "")} <OpenInNewIcon />
						</Button>
					</div>
				</div>
			) : null}
			{reading.length > 0 ? <p className={styles.quiet}>{t("itsWord")}</p> : null}
			<Collapsible.Root>
				<Collapsible.Trigger className={styles.advanced}>
					{t("eachTool")} <ExpandMoreIcon />
				</Collapsible.Trigger>
				<Collapsible.Panel>
					<ul>
						{shown.map((tool) =>
							row(
								tool.name,
								decided(tool).by === "changed" ? t("toolChanged") : tool.description.slice(0, 140),
								[tool],
							),
						)}
					</ul>
				</Collapsible.Panel>
			</Collapsible.Root>
		</>
	);
}
