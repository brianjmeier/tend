// app/modal-focus-trap.js
// One shared modal focus-trap. role=dialog/aria-modal announces modality but does
// NOT enforce focus containment, so each modal cycles Tab among its own visible,
// enabled controls. The remote-add and new-context modals had byte-identical trap
// handlers (modulo which modal + which focusables getter); this is that handler,
// parameterized.
//
// DOM-free at module load (it only references the DOM inside the handler), so it
// imports cleanly under the headless bootstrap test.

/**
 * Wire a Tab focus-trap onto `modal`. `getFocusables` returns the current ordered
 * list of focusable controls (recomputed per keypress so it follows the visible
 * step). No-op for any key other than Tab, and when there are no focusables.
 */
export function installModalFocusTrap(modal, getFocusables) {
	modal.addEventListener("keydown", (event) => {
		if (event.key !== "Tab") return;
		const focusables = getFocusables();
		if (!focusables.length) return;
		const first = focusables[0];
		const last = focusables[focusables.length - 1];
		const active = document.activeElement;
		if (event.shiftKey && (active === first || !modal.contains(active))) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && (active === last || !modal.contains(active))) {
			event.preventDefault();
			first.focus();
		}
	});
}
