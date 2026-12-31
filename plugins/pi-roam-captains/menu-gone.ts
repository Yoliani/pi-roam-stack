// A window opened from a row's menu waits here for the menu to be gone. Chosen by keyboard, the menu fades out first and
// then gives the focus back to the row, whatever has it by then: a window open already would lose it, and what the person
// types there. Pi's own dialogs tell the menu to leave the focus alone; an action of a plugin can't.

/** The row's menus of the coding app, at its dots and where the mouse was. On a phone it is a sheet, which returns none. */
const MENUS = "[data-coding-menu], [data-coding-context-menu]";

/** The longest it waits, in ms: a menu that stays keeps no window closed. */
const MOST = 1_000;

/**
 * Resolves once no row's menu is on the page, and the focus is back where it gives it. The action chosen must not wait for
 * this: the menu stays as long as that runs.
 */
export async function menuGone(): Promise<void> {
	// First out of the choice itself, which closes the menu: that would take a window above it along.
	await new Promise((done) => setTimeout(done));
	const end = performance.now() + MOST;
	// It gives the focus back right as it goes, so before the next frame.
	while (document.querySelector(MENUS) !== null && performance.now() < end)
		await new Promise((done) => requestAnimationFrame(done));
}
