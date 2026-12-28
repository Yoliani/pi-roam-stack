// The services an agent may ask a person to connect, by name. A fixed list: an agent can't name an address, so no mail
// or page can have it ask for a sign-in at a server of its own.
import type { Connection } from "./contract.ts";
import type { BuiltInId } from "./services.ts";

export interface Connectable {
	readonly name: string;
	/** One of these says what it is: built in, an MCP server (`FEATURED`), or a pack's. */
	readonly service?: BuiltInId;
	readonly url?: string;
	readonly pack?: string;
	/** Its site, for its logo, where `url` doesn't say it. */
	readonly site?: string;
}
export const CONNECTABLE: readonly Connectable[] = [
	{ name: "Gmail", service: "gmail" },
	{ name: "Google Drive", service: "drive" },
	{ name: "Notion", url: "https://mcp.notion.com/mcp" },
	{ name: "Linear", url: "https://mcp.linear.app/mcp" },
	{ name: "Canva", url: "https://mcp.canva.com/mcp" },
	{ name: "monday", url: "https://mcp.monday.com/mcp" },
	{ name: "Cloudflare", pack: "cloudflare", site: "https://cloudflare.com" },
	{ name: "X", pack: "x", site: "https://x.com" },
	{ name: "LinkedIn", pack: "linkedin", site: "https://www.linkedin.com" },
];
export const connectable = (name: string): Connectable | undefined => CONNECTABLE.find((one) => one.name === name);

type Which = Pick<Connection, "service" | "added" | "pack">;
/** Whether `one` is an account of that service. */
export const isOf = ({ pack, service, url }: Connectable, one: Which): boolean =>
	service !== undefined
		? one.service === service
		: url !== undefined
			? one.added?.url === url
			: one.added !== undefined && one.pack?.name === pack;

/** Whether only a new sign-in brings the account back. */
export const isSignedOut = ({ added, status }: Pick<Connection, "added" | "status">): boolean =>
	status === "again" || (status === "off" && added?.signIn !== "none");
