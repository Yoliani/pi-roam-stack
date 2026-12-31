// One frame of a video. A `video` element that is never on the page and never plays asks for the start of the file, for
// its index where that stands at the end, and for the part around the frame: the browser does that with ranges. Once the
// frame is drawn, the element lets go of the file and of what it decoded.

import { LIMITS } from "./kinds.ts";
import { drawn, type Fit, packed, type Thumb } from "./pictures.ts";

/** Where the frame is taken: a little into the video, as many start with a black one. */
const at = (seconds: number) => (Number.isFinite(seconds) ? Math.min(1, seconds / 10) : 0);

/** A frame of the video at `address`; none where the browser can't read it, or not in time. */
export async function frameOf(address: string, fit: Fit, signal: AbortSignal | undefined): Promise<Thumb | undefined> {
	const video = document.createElement("video");
	video.muted = true;
	video.playsInline = true;
	video.preload = "metadata";
	const stop = AbortSignal.any([AbortSignal.timeout(LIMITS.videoMs), ...(signal === undefined ? [] : [signal])]);
	const until = (event: string) =>
		new Promise<boolean>((done) => {
			if (stop.aborted) return done(false);
			video.addEventListener(event, () => done(true), { once: true });
			video.addEventListener("error", () => done(false), { once: true });
			stop.addEventListener("abort", () => done(false), { once: true });
		});
	try {
		const known = until("loadedmetadata");
		video.src = address;
		// A file may hold sound alone.
		if (!(await known) || video.videoWidth === 0) return undefined;
		const { duration, videoWidth: width, videoHeight: height } = video;
		if (width * height > LIMITS.pixels) return undefined;
		const there = until("seeked");
		video.currentTime = at(duration);
		if (!(await there)) return undefined;
		const to = drawn(width, height, fit);
		const canvas = document.createElement("canvas");
		canvas.width = to.width;
		canvas.height = to.height;
		const context = canvas.getContext("2d");
		if (context === null) return undefined;
		context.imageSmoothingQuality = "high";
		context.drawImage(video, 0, 0, width, to.shown, 0, 0, to.width, to.height);
		// Before the frame is compressed: until then the browser reads on.
		letGo(video);
		const thumb = await packed(canvas);
		return thumb === undefined || !Number.isFinite(duration) ? thumb : { ...thumb, seconds: duration };
	} finally {
		letGo(video);
	}
}

/** As the standard says to: without its file, `video` ends its requests and drops its decoder. */
function letGo(video: HTMLVideoElement): void {
	if (!video.hasAttribute("src")) return;
	video.removeAttribute("src");
	video.load();
}

/** `seconds` as a player says it: 0:07, 12:30, 1:02:03. */
export function lengthOf(seconds: number): string {
	const whole = Math.max(1, Math.round(seconds));
	const two = (part: number) => String(part).padStart(2, "0");
	const [hours, minutes] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60];
	return hours > 0 ? `${hours}:${two(minutes)}:${two(whole % 60)}` : `${minutes}:${two(whole % 60)}`;
}
