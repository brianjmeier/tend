// Fractal slice 7 — the pure pane model behind the multiplexer (design rule 5).
//
// A workspace is 1–4 panes, each owning ONE screen-model state ({level,
// contextId?, sessionId?}). Exactly one pane is focused. The ops are immutable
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
	const first = mkPane("p1", { level: "empty" });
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

// A screen state's SUBJECT identity: the thing the pane is showing, regardless
// of which pane (or how) it's shown. A session is identified by sessionId alone —
// its contextId is breadcrumb context that changes when the session moves contexts,
// not identity. Unknown/malformed states get no subject (null), so they never
// match anything.
export function paneSubject(screenState) {
	const level = screenState?.level;
	if (level === "context" && screenState.contextId) return `context:${screenState.contextId}`;
	if (level === "session" && screenState.sessionId) return `session:${screenState.sessionId}`;
	// {level:"empty"} (the composer tile) and {level:"board"} (retired) carry no
	// subject — they never match a findPaneBySubject query and are not elements.
	return null;
}

// Find the pane already showing `screenState`'s subject, if any — the canvas
// invariant is one tile per subject (sidebar rows, board cards, and tiles are
// projections of the SAME model; opening a subject twice duplicates nothing,
// it refocuses). `excludeIds` lets the caller exempt panes from the match
// (e.g. the primary, when deliberately mirroring its live session into a tile).
export function findPaneBySubject(ws, screenState, excludeIds = []) {
	const subject = paneSubject(screenState);
	if (!subject) return null;
	return (
		ws.panes.find((p) => !excludeIds.includes(p.id) && paneSubject(p.screenState) === subject) ?? null
	);
}

// ---------------------------------------------------------------- persistence
// 024 slice 5: arrangements persist across restarts (Cursor parity). Core
// decides what a valid (de)serialized workspace IS; the renderer only owns the
// storage medium (localStorage, keyed per transport profile). Restored
// SUBJECTS are not validated against a board here — the existing per-pane
// reconcile on the first board snapshot already walks vanished subjects back
// up their own breadcrumb, so restore is purely structural.

export function serializeWorkspace(ws) {
	return {
		v: 1,
		seq: ws.seq,
		focusedId: ws.focusedId,
		panes: ws.panes.map((p) => ({ id: p.id, screenState: p.screenState })),
	};
}

// A screen state from untrusted storage: exact shape or nothing. Workspaces
// persisted before the island→context rename carried {level: "island",
// islandId} — accept them and restore the canonical shape (write-back happens
// on the next persist).
function sanitizeScreen(raw) {
	const level = raw?.level === "island" ? "context" : raw?.level;
	const contextId =
		typeof raw?.contextId === "string" && raw.contextId
			? raw.contextId
			: typeof raw?.islandId === "string" && raw.islandId
				? raw.islandId
				: undefined;
	// {level:"board"} retired (ticket 025): persisted board panes restore as the
	// empty/composer tile, same spirit as the island→context shim.
	if (level === "empty" || level === "board") return { level: "empty" };
	if (level === "context" && contextId) {
		return { level: "context", contextId };
	}
	if (level === "session" && contextId && typeof raw.sessionId === "string" && raw.sessionId) {
		return { level: "session", contextId, sessionId: raw.sessionId };
	}
	return null;
}

// Rebuild a workspace from serialized form. Structural rules: ≤ CAP panes,
// unique p<N> ids, valid screen states, the primary ("p1") present (it hosts
// the renderer's singleton containers), focus on a real pane, seq never below
// the highest live id (so future adds never collide). One tile per subject
// holds across restarts too: a secondary whose subject an earlier SECONDARY
// already shows is dropped (sharing the primary's subject stays legal — that's
// the session screen's deliberate ⧉ mirror). Anything unsalvageable → null;
// the caller falls back to createWorkspace().
export function restoreWorkspace(raw) {
	if (!raw || raw.v !== 1 || !Array.isArray(raw.panes)) return null;
	const panes = [];
	const seen = new Set();
	const secondarySubjects = new Set();
	for (const entry of raw.panes) {
		if (panes.length >= CAP) break; // cap SURVIVORS, not raw entries
		const id = typeof entry?.id === "string" && /^p\d+$/.test(entry.id) ? entry.id : null;
		const screenState = sanitizeScreen(entry?.screenState);
		if (!id || seen.has(id) || !screenState) continue;
		if (id !== "p1") {
			const subject = paneSubject(screenState);
			if (secondarySubjects.has(subject)) continue;
			secondarySubjects.add(subject);
		}
		seen.add(id);
		panes.push(mkPane(id, screenState));
	}
	if (panes.length === 0 || !seen.has("p1")) return null;
	const focusedId = typeof raw.focusedId === "string" && seen.has(raw.focusedId) ? raw.focusedId : "p1";
	const maxId = Math.max(...panes.map((p) => Number(p.id.slice(1))));
	const seq = Number.isInteger(raw.seq) && raw.seq >= maxId ? raw.seq : maxId;
	return { panes, focusedId, seq };
}
