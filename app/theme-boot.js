// Ticket 024: apply the persisted theme BEFORE styles paint so a porcelain/
// graphite user never sees a slate flash. Loaded as a plain blocking script in
// <head> (the app itself stays a deferred ES module); keep this file to the
// one job — everything else about theming lives in main.js.
(() => {
	try {
		const theme = window.localStorage?.getItem("tend.theme");
		if (theme === "porcelain" || theme === "graphite" || theme === "slate") {
			document.documentElement.dataset.theme = theme;
		}
	} catch {
		/* storage unavailable (private mode, serve sandbox) — slate default */
	}
})();
