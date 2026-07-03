// Fractal slice 7 — the pure pane model behind the multiplexer (design rule 5).
//
// A workspace is 1–4 panes, each owning ONE screen-model state ({level,
// islandId?, sessionId?}). Exactly one pane is focused. The ops are immutable
// (return a new workspace or identity when nothing changes) and DOM-free — the
// renderer in main.js projects this model onto #workspace. main.js keeps the old
// single `screenState` as the FOCUSED pane's screenState so every existing
// navigation/morph/hash path keeps operating on one screen; the other panes are
// read-only projections fanned out from the same feed.
//
// Identity discipline: pane ids are minted from a monotonic counter that NEVER
// reuses a live id (closing a pane frees nothing — the counter only climbs), so
// a survivor keeps its id across closes and re-adds. Ops that would be a no-op
// (cap reached, focusing the already-focused/unknown pane, closing the last
// pane) return the SAME workspace object, so callers can cheaply skip re-renders
// with a `next === ws` check.

const CAP = 4;

// The id counter is workspace-local: it rides on the workspace object so the
// module is stateless and two workspaces never collide. createWorkspace seeds it
// at 1 (the board pane) and every addPane bumps it — never reusing a live slot.
function mkPane(id, screenState) {
	return { id, screenState };
}

export function createWorkspace() {
	const first = mkPane("p1", { level: "board" });
	return { panes: [first], focusedId: first.id, seq: 1 };
}

// Open `screenState` in a brand-new focused pane. Capped at 4 — a fifth add is
// identity. The new pane's id is `p<seq+1>` where seq only ever climbs, so ids
// stay unique even after intervening closes.
export function addPane(ws, screenState) {
	if (ws.panes.length >= CAP) return ws;
	const seq = ws.seq + 1;
	const pane = mkPane("p" + seq, screenState);
	return { panes: [...ws.panes, pane], focusedId: pane.id, seq };
}

// Close a pane. The last pane can't close (identity). If the closed pane was
// focused, focus falls to its left neighbor (or the new first pane); closing an
// unfocused pane leaves focus put. seq is preserved so future adds never reuse
// the freed id.
export function closePane(ws, id) {
	if (ws.panes.length <= 1) return ws;
	const ix = ws.panes.findIndex((p) => p.id === id);
	if (ix < 0) return ws;
	const panes = ws.panes.filter((p) => p.id !== id);
	let focusedId = ws.focusedId;
	if (ws.focusedId === id) {
		focusedId = panes[Math.max(0, ix - 1)].id;
	}
	return { panes, focusedId, seq: ws.seq };
}

// Move focus to a real, not-already-focused pane. Unknown id or already-focused
// → identity.
export function focusPane(ws, id) {
	if (ws.focusedId === id) return ws;
	if (!ws.panes.some((p) => p.id === id)) return ws;
	return { panes: ws.panes, focusedId: id, seq: ws.seq };
}

// Replace one pane's screenState in place (used when the focused pane navigates
// or a fan-out reconcile follows a moved/dismissed subject). Identity when the
// pane is unknown or the state is referentially unchanged.
export function setPaneScreen(ws, id, screenState) {
	const ix = ws.panes.findIndex((p) => p.id === id);
	if (ix < 0) return ws;
	if (ws.panes[ix].screenState === screenState) return ws;
	const panes = ws.panes.slice();
	panes[ix] = mkPane(id, screenState);
	return { panes, focusedId: ws.focusedId, seq: ws.seq };
}

// 024 slice 4: swap two panes' grid positions (drag a tile onto a sibling).
// Order IS the layout — ids, screens, and focus ride along untouched. Unknown
// ids or a self-swap → identity.
export function swapPanes(ws, idA, idB) {
	if (idA === idB) return ws;
	const ixA = ws.panes.findIndex((p) => p.id === idA);
	const ixB = ws.panes.findIndex((p) => p.id === idB);
	if (ixA < 0 || ixB < 0) return ws;
	const panes = ws.panes.slice();
	[panes[ixA], panes[ixB]] = [panes[ixB], panes[ixA]];
	return { panes, focusedId: ws.focusedId, seq: ws.seq };
}

// The locked grid key for a pane count: 1 full / 2 vertical split / 3 main +
// stacked / 4 two-by-two. Drives #workspace[data-n] CSS.
export function layoutFor(n) {
	if (n <= 1) return "full";
	if (n === 2) return "vertical";
	if (n === 3) return "main-stacked";
	return "grid";
}

export function focusedPane(ws) {
	return ws.panes.find((p) => p.id === ws.focusedId) ?? ws.panes[0];
}
