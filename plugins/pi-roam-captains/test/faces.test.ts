// The faces as they are stored and shown, and what the library's images may hold.
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { Face } from "../contract.ts";
import { avatarOf, avatarsIn, DRAWN_FACES, faceUrl, PACKS, shownFace } from "../faces.ts";

const EVERY = PACKS.flatMap((pack) => avatarsIn(pack));

it("offers the library's eight packs, each avatar under an id a captain can store", () => {
	assert.deepEqual(
		PACKS.map((pack) => [pack, avatarsIn(pack).length]),
		[
			["doodles", 20],
			["blocks", 26],
			["profiles", 32],
			["bloom", 8],
			["stamps", 16],
			["pixels", 16],
			["blots", 20],
			["bauhaus", 25],
		],
	);
	assert.equal(new Set(EVERY.map(({ face }) => face)).size, EVERY.length);
	for (const { face } of EVERY) assert.equal(checkValue(Face, face), undefined, face);
	for (const pack of PACKS)
		assert.equal(new Set(avatarsIn(pack).map(({ name }) => name)).size, avatarsIn(pack).length);
});

it("holds nothing in an avatar that runs or leads out of the image", () => {
	for (const { face, svg } of EVERY) {
		assert.doesNotMatch(svg, /<(script|style|foreignObject|image|a|animate|set)\b| on[a-z]+=|javascript:/i, face);
		assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ""), /href="(?!#)|url\((?!#)|:\/\//, face);
	}
});

it("shows a stored face, and the drawn one a captain's id picks for none or one it doesn't know", () => {
	const crown = avatarOf("winkfold:pixels/crown")!;
	assert.equal(crown.name, "Crown");
	assert.equal(faceUrl(crown.face, "w1"), `data:image/svg+xml,${encodeURIComponent(crown.svg)}`);
	assert.equal(shownFace("drawn:3", "w1"), "drawn:3");
	const own = shownFace("", "w1");
	assert.ok(DRAWN_FACES.includes(own));
	// As one a later version's library has.
	assert.equal(shownFace("winkfold:pixels/not-here", "w1"), own);
	assert.equal(faceUrl("winkfold:pixels/not-here", "w1"), faceUrl(own, "w1"));
	const picture = "data:image/png;base64,iVBORw0KGgo=";
	assert.equal(faceUrl(picture, "w1"), picture);
});
