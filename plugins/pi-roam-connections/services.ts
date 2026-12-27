// The services a person can connect: where each one is, what Pi asks for, and the only tools an agent gets.
// Another service of a known provider is one more entry here; another provider also needs its sign-in in `server/providers.ts`.
import { oneOf, type Static, str } from "@earendil-works/pi-roam/v1";
import { type ActionKind, isWorking, WORKING_KINDS } from "./rules.ts";

/** Who a person signs in with. Services of one provider share its client. */
export const ProviderId = oneOf("google");
export type ProviderId = Static<typeof ProviderId>;
export const BuiltInId = oneOf("gmail", "drive");
export type BuiltInId = Static<typeof BuiltInId>;
/** A built-in service, or one a person added (`added.ts`). */
export const ServiceId = str({ min: 1, max: 64 });
export type ServiceId = string;

export interface Service {
	readonly provider: ProviderId;
	readonly title: string;
	/** Its MCP server. */
	readonly url: string;
	readonly scopes: readonly string[];
	/** What Pi asks for on top, only once a person lets agents ask to send. */
	readonly sendScope?: string;
	/** What each tool does. Everything else the server lists (forward, trash, share, label, update) is left out and refused. */
	readonly tools: Readonly<Record<string, ActionKind>>;
}

export const PROVIDER_TITLES: Readonly<Record<ProviderId, string>> = { google: "Google" };

export const SERVICES: Readonly<Record<BuiltInId, Service>> = {
	gmail: {
		provider: "google",
		title: "Gmail",
		url: "https://gmailmcp.googleapis.com/mcp/v1",
		scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.drafts.create"],
		// The narrowest that sends: it reads, changes and deletes nothing. Google's `forward` would need far more.
		sendScope: "https://www.googleapis.com/auth/gmail.send",
		tools: {
			search_threads: "read",
			get_thread: "read",
			get_message: "read",
			list_labels: "read",
			list_drafts: "read",
			get_draft: "read",
			create_draft: "draft",
			// Its `replyThreadId` answers, its `draftId` sends a draft: Google's `reply` picks recipients itself.
			send_message: "send",
		},
	},
	drive: {
		provider: "google",
		title: "Google Drive",
		url: "https://drivemcp.googleapis.com/mcp/v1",
		scopes: ["https://www.googleapis.com/auth/drive.readonly"],
		tools: {
			search_files: "read",
			list_recent_files: "read",
			get_file_metadata: "read",
			read_file_content: "read",
			download_file_content: "read",
			list_shared_drives: "read",
			get_shared_drive_metadata: "read",
		},
	},
};

export const PROVIDER_IDS = Object.keys(PROVIDER_TITLES) as ProviderId[];
export const SERVICE_IDS = Object.keys(SERVICES) as BuiltInId[];
export const builtIn = (service: ServiceId): BuiltInId | undefined => SERVICE_IDS.find((one) => one === service);
/** Where a person takes back what they always allowed at the provider. */
export const SAVED_ANSWERS: { readonly [P in ProviderId]?: string } = {
	google: "https://studio.workspace.google.com/settings",
};

/** What a person reads for a service: an added one brings its own name. */
export const titleOf = (service: ServiceId, title?: string): string => {
	const known = builtIn(service);
	return known ? SERVICES[known].title : title || "A service";
};

/** What `tool` does, `undefined` for one agents never get. */
export const kindOf = (service: ServiceId, tool: string): ActionKind | undefined => {
	const known = builtIn(service);
	const tools = known ? SERVICES[known].tools : {};
	const kind = Object.hasOwn(tools, tool) ? tools[tool] : undefined;
	return kind && isWorking(kind) ? kind : undefined;
};
/** The kinds of action `service` has. */
export const kindsOf = (service: BuiltInId) =>
	WORKING_KINDS.filter((kind) => Object.values(SERVICES[service].tools).includes(kind));
