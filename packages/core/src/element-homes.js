// Element homes — the model behind "home vs. view" (ticket 025,
// docs/proposals/elements.md). One collection of ELEMENTS (context overviews +
// isolated session terminals), two containers (sidebar / canvas), and a hard
// separation between where an element LIVES (its home) and where you're LOOKING
// at it (a transient canvas view).
//
// Homes change ONLY on an explicit drag between surfaces. Clicking opens a
// TRANSIENT view (macOS-Dock / VS-Code-preview model: one reusable slot,
// promoted on real interaction) and never touches a home. The whole point is
// that membership is DERIVED, not stored — the sidebar is "every context
// without a non-transient tile, plus every pinned session without one" — so
// "exactly one home" cannot be corrupted by a missed bookkeeping write.
//
// Pure + DOM-free, and every op follows the pane-layout idiom: identity (the
// SAME homes/ws object back) on any no-op, so callers cheap-check next === prev.

import { addPane, findPaneBySubject, focusPane, setPaneScreen } from "./pane-layout.js";

// The persisted, per-profile homes state. `order` is sidebar-ordering memory
// (drag to reorder; survives round trips), `pinned` is sessions whose home is
// the sidebar, `transientPaneId` marks the one reusable preview pane.
export function createHomes() {
	return { v: 1, order: [], pinned: [], transientPaneId: null };
}

// A subject's stable element identity. Sessions are identified by sessionId
// alone — the context crumb is breadcrumb, not identity, so a moved session is
// the same element. Empty/board/null carry no element.
export function elementKey(subject) {
	const level = subject?.level;
	if (level === "context" && subject.contextId) return `context:${subject.contextId}`;
	if (level === "session" && subject.sessionId) return `session:${subject.sessionId}`;
	return null;
}

// ---------------------------------------------------------------- derivation

function contextsOf(contexts) {
	return Array.isArray(contexts) ? contexts : [];
}

// The subject a pane is showing, only if it carries an element (context/session).
function paneElementKey(pane) {
	const level = pane?.screenState?.level;
	if (level === "context" && pane.screenState.contextId) return `context:${pane.screenState.contextId}`;
	if (level === "session" && pane.screenState.sessionId) return `session:${pane.screenState.sessionId}`;
	return null;
}

// Set of element keys with a NON-transient tile — those are canvas-homed and so
// have no sidebar handle. Plus the transient pane's element key (open-as-stub).
function homedAndTransient(homes, ws) {
	const homed = new Set();
	let transientKey = null;
	for (const pane of ws?.panes ?? []) {
		const key = paneElementKey(pane);
		if (!key) continue;
		if (pane.id === homes.transientPaneId) transientKey = key;
		else homed.add(key);
	}
	return { homed, transientKey };
}

// Derive the sidebar rows: every context WITHOUT a non-transient tile, plus
// every pinned session WITHOUT one. Ordered by `homes.order` (known keys first,
// in stored order), then everything else in payload order. Dead entries (a
// pinned session in no context) are skipped. A row's `open` flag is true when
// its element is the transient pane's subject (rendered as a stub).
export function deriveSidebar(homes, contexts, ws) {
	const list = contextsOf(contexts);
	const { homed, transientKey } = homedAndTransient(homes, ws);

	// Which context owns each session id (for pinned-session crumb + liveness).
	const sessionOwner = new Map();
	for (const context of list) {
		for (const session of context?.sessions ?? []) {
			if (session?.id != null) sessionOwner.set(String(session.id), String(context.id));
		}
	}

	// Candidate rows, keyed, in payload order (contexts then pinned sessions).
	const candidates = new Map();
	for (const context of list) {
		const id = String(context?.id ?? "");
		if (!id) continue;
		candidates.set(`context:${id}`, { key: `context:${id}`, kind: "context", contextId: id, context });
	}
	for (const sessionId of homes.pinned ?? []) {
		const sid = String(sessionId ?? "");
		if (!sid) continue;
		const contextId = sessionOwner.get(sid);
		if (!contextId) continue; // dead pin: session exists in no context — skip.
		candidates.set(`session:${sid}`, { key: `session:${sid}`, kind: "session", contextId, sessionId: sid });
	}

	// A candidate is a sidebar handle unless it is canvas-homed (non-transient tile).
	const rows = [];
	const emitted = new Set();
	const emit = (key) => {
		if (emitted.has(key)) return;
		const candidate = candidates.get(key);
		if (!candidate || homed.has(key)) return;
		emitted.add(key);
		rows.push({ ...candidate, open: key === transientKey });
	};

	for (const key of homes.order ?? []) emit(String(key));
	for (const key of candidates.keys()) emit(key);
	return rows;
}

// ---------------------------------------------------------------- pure ops

// Open a transient view of `subject` on the canvas. Homes are untouched except
// for the transient marker. Slot preference:
//   1. a pane already showing this subject → just focus it (identity homes);
//   2. the existing transient pane → reuse it (preview-tab swap);
//   3. an {level:"empty"} pane → it becomes the transient;
//   4. addPane below cap → the new pane is the transient;
//   5. at cap → the FOCUSED pane's subject is replaced; it becomes transient.
// Returns { homes, ws, paneId }.
export function openTransient(homes, ws, subject) {
	const existing = findPaneBySubject(ws, subject);
	if (existing) {
		return { homes, ws: focusPane(ws, existing.id), paneId: existing.id };
	}

	// Reuse the current transient slot if it is still a live pane.
	if (homes.transientPaneId && ws.panes.some((p) => p.id === homes.transientPaneId)) {
		const paneId = homes.transientPaneId;
		return { homes, ws: focusPane(setPaneScreen(ws, paneId, subject), paneId), paneId };
	}

	// Reuse an empty pane, if any.
	const empty = ws.panes.find((p) => p.screenState?.level === "empty");
	if (empty) {
		const nextWs = focusPane(setPaneScreen(ws, empty.id, subject), empty.id);
		return { homes: withTransient(homes, empty.id), ws: nextWs, paneId: empty.id };
	}

	// Split below cap.
	const split = addPane(ws, subject);
	if (split !== ws) {
		const paneId = split.focusedId;
		return { homes: withTransient(homes, paneId), ws: split, paneId };
	}

	// At cap: take over the focused pane.
	const paneId = ws.focusedId;
	const nextWs = focusPane(setPaneScreen(ws, paneId, subject), paneId);
	return { homes: withTransient(homes, paneId), ws: nextWs, paneId };
}

function withTransient(homes, paneId) {
	if (homes.transientPaneId === paneId) return homes;
	return { ...homes, transientPaneId: paneId };
}

// Promote the transient pane to canvas-homed: clear the transient marker and,
// if its subject is a pinned session, unpin it (the canvas is its home now).
// Unknown pane or already non-transient → identity.
export function promotePane(homes, ws, paneId) {
	if (homes.transientPaneId !== paneId) return homes;
	const pane = (ws?.panes ?? []).find((p) => p.id === paneId);
	let next = { ...homes, transientPaneId: null };
	if (pane) {
		const key = paneElementKey(pane);
		if (key?.startsWith("session:")) {
			const sessionId = key.slice("session:".length);
			if (next.pinned.includes(sessionId)) {
				next = { ...next, pinned: next.pinned.filter((id) => id !== sessionId) };
			}
		}
	}
	return next;
}

// ✕ semantics. A TRANSIENT pane just closes (its home was never the canvas). A
// NON-transient (homed) pane closes AND homes the element in the sidebar:
// session subjects join `pinned`; context membership is automatic (no tile ⇒
// sidebar). Closing the last pane swaps its subject to {level:"empty"} instead
// of leaving zero panes. Returns { homes, ws }.
export function parkPane(homes, ws, paneId) {
	const pane = (ws?.panes ?? []).find((p) => p.id === paneId);
	if (!pane) return { homes, ws };

	const wasTransient = homes.transientPaneId === paneId;
	const key = paneElementKey(pane);

	let nextHomes = homes;
	// A homed session goes home to the sidebar → pin it. Contexts never pin
	// (membership is derived). Transient views never pin (a browse never homes).
	if (!wasTransient && key?.startsWith("session:")) {
		const sessionId = key.slice("session:".length);
		if (!nextHomes.pinned.includes(sessionId)) {
			nextHomes = { ...nextHomes, pinned: [...nextHomes.pinned, sessionId] };
		}
	}
	// Closing the pane clears a dangling transient marker.
	if (wasTransient && nextHomes.transientPaneId === paneId) {
		nextHomes = { ...nextHomes, transientPaneId: null };
	}

	let nextWs;
	if (ws.panes.length <= 1) {
		nextWs = setPaneScreen(ws, paneId, { level: "empty" });
	} else {
		nextWs = closePaneLocal(ws, paneId);
	}
	return { homes: nextHomes, ws: nextWs };
}

// closePane, inlined to avoid an import cycle risk and to keep this module's
// dependency surface tight — same contract as pane-layout.closePane.
function closePaneLocal(ws, id) {
	const ix = ws.panes.findIndex((p) => p.id === id);
	if (ix < 0) return ws;
	if (ws.panes.length <= 1) return ws;
	const panes = ws.panes.filter((p) => p.id !== id);
	let focusedId = ws.focusedId;
	if (ws.focusedId === id) focusedId = panes[Math.max(0, ix - 1)].id;
	return { panes, focusedId, seq: ws.seq };
}

// The sidebar→canvas drag: home an element on the canvas as a NON-transient
// tile. Already visible → identity on both. Session subjects leave `pinned`;
// `order` keeps the key (a stable slot if the element ever comes back — but
// membership derivation already handles that, so order is left untouched here).
// Cap full → the focused pane is replaced (still non-transient). Returns
// { homes, ws }.
export function moveHomeToCanvas(homes, ws, subject) {
	const existing = findPaneBySubject(ws, subject);
	if (existing) {
		// Same subject visible: identity on ws. If it happened to be the transient
		// slot, a drag homes it — clear the marker.
		const nextHomes =
			homes.transientPaneId === existing.id ? { ...homes, transientPaneId: null } : homes;
		return { homes: unpinSubject(nextHomes, subject), ws };
	}

	let nextWs = addPane(ws, subject);
	if (nextWs === ws) {
		// Cap full: replace the focused pane.
		const paneId = ws.focusedId;
		nextWs = focusPane(setPaneScreen(ws, paneId, subject), paneId);
	}
	return { homes: unpinSubject(homes, subject), ws: nextWs };
}

function unpinSubject(homes, subject) {
	const key = elementKey(subject);
	if (!key?.startsWith("session:")) return homes;
	const sessionId = key.slice("session:".length);
	if (!homes.pinned.includes(sessionId)) return homes;
	return { ...homes, pinned: homes.pinned.filter((id) => id !== sessionId) };
}

// Prune `order`/`pinned` entries for dead entities and clear a dangling
// transientPaneId. Run on every board reconcile. Identity when already clean.
export function normalizeHomes(homes, contexts, ws) {
	const list = contextsOf(contexts);
	const liveContexts = new Set(list.map((c) => String(c?.id ?? "")).filter(Boolean));
	const liveSessions = new Set();
	for (const context of list) {
		for (const session of context?.sessions ?? []) {
			if (session?.id != null) liveSessions.add(String(session.id));
		}
	}

	const order = (homes.order ?? []).filter((key) => {
		const str = String(key);
		if (str.startsWith("context:")) return liveContexts.has(str.slice("context:".length));
		if (str.startsWith("session:")) return liveSessions.has(str.slice("session:".length));
		return false;
	});
	const pinned = (homes.pinned ?? []).filter((id) => liveSessions.has(String(id)));
	const transientLive = homes.transientPaneId && (ws?.panes ?? []).some((p) => p.id === homes.transientPaneId);
	const transientPaneId = transientLive ? homes.transientPaneId : null;

	const orderSame = order.length === (homes.order ?? []).length;
	const pinnedSame = pinned.length === (homes.pinned ?? []).length;
	if (orderSame && pinnedSame && transientPaneId === homes.transientPaneId) return homes;
	return { ...homes, order, pinned, transientPaneId };
}

// ---------------------------------------------------------------- persistence
// Exact-shape-or-nothing per entry, same discipline as restoreWorkspace.

export function serializeHomes(homes) {
	return {
		v: 1,
		order: [...(homes.order ?? [])],
		pinned: [...(homes.pinned ?? [])],
		transientPaneId: homes.transientPaneId ?? null,
	};
}

export function restoreHomes(raw) {
	if (!raw || raw.v !== 1) return null;
	const order = (Array.isArray(raw.order) ? raw.order : []).filter(
		(key) => typeof key === "string" && key,
	);
	const pinned = (Array.isArray(raw.pinned) ? raw.pinned : []).filter(
		(id) => typeof id === "string" && id,
	);
	const transientPaneId =
		typeof raw.transientPaneId === "string" && raw.transientPaneId ? raw.transientPaneId : null;
	return { v: 1, order, pinned, transientPaneId };
}
