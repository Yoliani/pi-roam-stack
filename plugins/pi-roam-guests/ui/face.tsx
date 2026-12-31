import { GroupIcon } from "@earendil-works/pi-roam/v1/web";
import { FACE_SIZE } from "../contract.ts";
import styles from "./guests.module.css";

/** A guest's picture, small and round, or the kind's icon. */
export const Face = ({ face }: { readonly face: string }) =>
	face === "" ? <GroupIcon /> : <img alt="" className={styles.face} src={face} />;

/** The same beside its words: as large and of the shape of a captain's beside its answers. */
export const Portrait = ({ face }: { readonly face: string }) => (
	<span aria-hidden="true" className={styles.portrait}>
		{face === "" ? <GroupIcon /> : <img alt="" src={face} />}
	</span>
);

/** A picture's middle, small enough to travel with every list. Adapted from Igor Warzocha's Guests (MIT, see LICENSE). */
export async function shrink(file: File): Promise<string> {
	const image = await createImageBitmap(file);
	const side = Math.min(image.width, image.height);
	const canvas = document.createElement("canvas");
	canvas.width = FACE_SIZE;
	canvas.height = FACE_SIZE;
	const from = [(image.width - side) / 2, (image.height - side) / 2, side, side] as const;
	canvas.getContext("2d")?.drawImage(image, ...from, 0, 0, FACE_SIZE, FACE_SIZE);
	return canvas.toDataURL("image/webp", 0.85);
}
