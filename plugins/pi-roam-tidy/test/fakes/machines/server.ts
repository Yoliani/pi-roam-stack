// Stands in for this repository's Machines sidebar: it declares the marks of a snoozed session, or, broken, doesn't.
import { bool, defineFacet, plugin, str } from "@earendil-works/pi-roam/v1";
import { serveMarks } from "@earendil-works/pi-roam/v1/server";

const { mark } = plugin("edgardo.machines");

export default defineFacet((host) => {
	if ((globalThis as { tidyTestSidebar?: { fails: boolean } }).tidyTestSidebar?.fails === true) return;
	serveMarks(host, [mark("snoozed", bool(), false), mark("snooze", str({ max: 300 }), "")]);
});
