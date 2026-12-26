import { connect as gemini } from "./dictation/gemini.ts";
import { connect as grok } from "./dictation/grok.ts";
import { connect as openai } from "./dictation/openai.ts";
import type { VoiceContext, VoiceSession } from "./provider.ts";

export interface Recording {
	ready: Promise<void>;
	audio(pcm: Buffer): void;
	finish(): Promise<string>;
	close(): Promise<void>;
	recoverableText?(): string;
}

const adapters = { openai, grok, gemini };

export async function start(ctx: VoiceContext): Promise<VoiceSession> {
	const { signal } = ctx;
	signal.throwIfAborted();
	// Setup and finish reject their own promises. Only recording errors are unsolicited.
	let listening = false;
	function fail(error: unknown) {
		if (!listening) return;
		listening = false;
		ctx.end(error instanceof Error ? error : new Error(String(error)), recording.recoverableText?.());
	}
	const recording = adapters[ctx.settings.provider](ctx, fail);
	let closing: Promise<void> | undefined;
	function cancel() {
		void close();
	}
	function close() {
		listening = false;
		signal.removeEventListener("abort", cancel);
		closing ??= recording.close();
		return closing;
	}
	signal.addEventListener("abort", cancel, { once: true });
	try {
		await recording.ready;
		signal.throwIfAborted();
		listening = true;
	} catch (error) {
		await close();
		throw error;
	}
	return {
		audio(pcm) {
			if (!listening) return;
			try {
				recording.audio(pcm);
			} catch (error) {
				fail(error);
			}
		},
		async finish() {
			listening = false;
			try {
				return { text: (await recording.finish()).trim() };
			} catch (error) {
				const partial = recording.recoverableText?.();
				if (partial && !signal.aborted) ctx.end(error instanceof Error ? error : new Error(String(error)), partial);
				throw error;
			}
		},
		close,
	};
}
