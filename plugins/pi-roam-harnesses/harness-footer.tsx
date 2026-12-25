// The composer's footer row, as Pi's session composer has it: the harness's logo, then its settings (model, effort,
// mode) as ghost pickers. A long list (OpenCode's models) gets a search. Without Approve the settings read as text.

import { Dropdown, SearchableDropdown } from "@earendil-works/elanor-react";
import { type Action, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Setting } from "./contract.ts";
import styles from "./harness-footer.module.css";
import { HARNESSES, type HarnessId } from "./harnesses.ts";
import { logoUrl, OPENCODE_PATH } from "./logos.ts";
import { messages } from "./messages.ts";

/** From how many options a picker gets a search. */
const SEARCH_FROM = 12;

type Option = Setting["options"][number];

export function HarnessLogo({ harness }: { readonly harness: HarnessId }) {
	const url = logoUrl(harness);
	const { title } = HARNESSES[harness];
	return url === undefined ? (
		<svg aria-label={title} className={styles.logo} data-harness-logo={harness} role="img" viewBox="0 0 24 24">
			<path d={OPENCODE_PATH} fill="currentColor" fillRule="evenodd" />
		</svg>
	) : (
		<img alt={title} className={styles.logo} data-harness-logo={harness} src={url} />
	);
}

export function HarnessFooter({
	harness,
	settings,
	configure,
	action,
}: {
	readonly harness: HarnessId;
	readonly settings: readonly Setting[];
	/** Sets a setting; `undefined`: the reader may not. */
	readonly configure: ((id: string, value: string) => void) | undefined;
	readonly action: Action;
}) {
	return (
		<>
			<span className={styles.harness}>
				<HarnessLogo harness={harness} />
				<span className={styles.title}>{HARNESSES[harness].title}</span>
			</span>
			{settings.map((setting) =>
				configure === undefined ? (
					<span className={styles.text} data-harness-setting={setting.id} key={setting.id}>
						{nameOf(setting, setting.value)}
					</span>
				) : setting.options.length >= SEARCH_FROM ? (
					<Searchable
						disabled={action.pending}
						key={setting.id}
						onPick={(value) => configure(setting.id, value)}
						setting={setting}
					/>
				) : (
					<Plain
						disabled={action.pending}
						key={setting.id}
						onPick={(value) => configure(setting.id, value)}
						setting={setting}
					/>
				),
			)}
		</>
	);
}

const nameOf = ({ options }: Setting, value: string) => options.find((one) => one.value === value)?.name ?? value;

function Plain({
	setting,
	onPick,
	disabled,
}: {
	readonly setting: Setting;
	readonly onPick: (value: string) => void;
	readonly disabled: boolean;
}) {
	return (
		<Dropdown.Root
			disabled={disabled}
			onValueChange={(next: string | null) => {
				if (next !== null && next !== setting.value) onPick(next);
			}}
			value={setting.value}
		>
			<Dropdown.Trigger
				aria-label={setting.name}
				className={styles.picker}
				data-harness-setting={setting.id}
				density="compact"
				variant="ghost"
			>
				<span className={styles.value}>{nameOf(setting, setting.value)}</span>
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{setting.options.map(({ value, name }) => (
								<Dropdown.Item data-harness-option={value} key={value} value={value}>
									<Dropdown.ItemText>{name}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

function Searchable({
	setting,
	onPick,
	disabled,
}: {
	readonly setting: Setting;
	readonly onPick: (value: string) => void;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const found = setting.options.filter(({ value, name }) =>
		words.every((word) => `${name} ${value}`.toLowerCase().includes(word)),
	);
	const selected = setting.options.find(({ value }) => value === setting.value) ?? null;
	return (
		<SearchableDropdown.Root<Option>
			autoHighlight
			disabled={disabled}
			filteredItems={found}
			isItemEqualToValue={(a, b) => a.value === b.value}
			items={setting.options}
			itemToStringLabel={({ name }) => name}
			onInputValueChange={setQuery}
			onOpenChange={(open) => {
				if (open) setQuery("");
			}}
			onValueChange={(next: Option | null) => {
				if (next !== null && next.value !== setting.value) onPick(next.value);
			}}
			value={selected}
		>
			<SearchableDropdown.Trigger
				aria-label={setting.name}
				className={styles.picker}
				data-harness-setting={setting.id}
				density="compact"
				variant="ghost"
			>
				<span className={styles.value}>{nameOf(setting, setting.value)}</span>
			</SearchableDropdown.Trigger>
			<SearchableDropdown.Portal>
				<SearchableDropdown.Positioner>
					<SearchableDropdown.Popup aria-label={setting.name}>
						<SearchableDropdown.InputGroup>
							<SearchableDropdown.Input aria-label={t("search")} placeholder={t("search")} />
						</SearchableDropdown.InputGroup>
						<SearchableDropdown.Empty>{t("noneFound")}</SearchableDropdown.Empty>
						<SearchableDropdown.List aria-label={setting.name}>
							{(option: Option) => (
								<SearchableDropdown.Item data-harness-option={option.value} key={option.value} value={option}>
									{option.name}
									<SearchableDropdown.ItemIndicator />
								</SearchableDropdown.Item>
							)}
						</SearchableDropdown.List>
					</SearchableDropdown.Popup>
				</SearchableDropdown.Positioner>
			</SearchableDropdown.Portal>
		</SearchableDropdown.Root>
	);
}
