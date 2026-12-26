export type RealtimeHandoffChannel = "commentary" | "speakable";

export type RealtimeHandoffTarget = { type: "delegation"; id: string } | { type: "session" };

interface RealtimeDelegationHandoffCallbacks {
	isActive(): boolean;
	onContext(target: RealtimeHandoffTarget, channel: RealtimeHandoffChannel, content: string): void;
	onSettled(id: string): void;
}

/** Routes a finished answer of Pi back to the request it is for, or to the call as a whole. */
export class RealtimeDelegationHandoff {
	private readonly callbacks: RealtimeDelegationHandoffCallbacks;
	private target: RealtimeHandoffTarget | undefined;

	constructor(callbacks: RealtimeDelegationHandoffCallbacks) {
		this.callbacks = callbacks;
	}

	/** What follows answers no request of this call. */
	agentStarted(): void {
		if (this.callbacks.isActive()) this.target ??= { type: "session" };
	}

	/** What follows answers delegation `id`. */
	activate(id: string): void {
		if (!this.callbacks.isActive() || (this.target?.type === "delegation" && this.target.id === id)) return;
		this.settleDelegation();
		this.target = { type: "delegation", id };
	}

	result(content: string): void {
		const text = content.trim();
		if (this.callbacks.isActive() && this.target && text) this.callbacks.onContext(this.target, "speakable", text);
	}

	settle(): void {
		this.settleDelegation();
		this.target = undefined;
	}

	clear(): void {
		this.target = undefined;
	}

	private settleDelegation(): void {
		if (this.target?.type === "delegation") this.callbacks.onSettled(this.target.id);
	}
}
