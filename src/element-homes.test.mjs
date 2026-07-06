import assert from "node:assert/strict";
import test from "node:test";
import {
	createHomes,
	deriveSidebar,
	elementKey,
	moveHomeToCanvas,
	normalizeHomes,
	openTransient,
	parkPane,
	promotePane,
	restoreHomes,
	serializeHomes,
} from "../packages/core/src/element-homes.js";
import { addPane, createWorkspace, focusPane, setPaneScreen } from "../packages/core/src/pane-layout.js";

// Elements model (ticket 025, docs/proposals/elements.md): every element has a
// HOME (sidebar or canvas) that changes only on explicit drags; clicking opens
// a TRANSIENT canvas view that never touches homes. Membership is DERIVED —
// sidebar = contexts without a non-transient tile + pinned sessions — so
// "exactly one home" cannot be corrupted by a missed bookkeeping write.
//
// All operations follow the pane-layout idiom: identity (the SAME homes/ws
// object back) on any no-op.

const EMPTY = { level: "empty" };
const CTX_A = { level: "context", contextId: "alpha" };
const CTX_B = { level: "context", contextId: "beta" };
const SES_1 = { level: "session", contextId: "alpha", sessionId: "s-1" };
const SES_2 = { level: "session", contextId: "beta", sessionId: "s-2" };

const board = () => [
	{ id: "alpha", name: "Alpha", sessions: [{ id: "s-1" }] },
	{ id: "beta", name: "Beta", sessions: [{ id: "s-2" }] },
];

const keysOf = (rows) => rows.map((row) => row.key);

test("createHomes shape and elementKey identity", () => {
	assert.deepEqual(createHomes(), { v: 1, order: [], pinned: [], transientPaneId: null });
	assert.equal(elementKey(CTX_A), "context:alpha");
	assert.equal(elementKey(SES_1), "session:s-1");
	// Session identity ignores the context crumb — a moved session is the same element.
	assert.equal(elementKey({ level: "session", contextId: "beta", sessionId: "s-1" }), "session:s-1");
	assert.equal(elementKey(EMPTY), null);
	assert.equal(elementKey({ level: "board" }), null);
	assert.equal(elementKey(null), null);
});

test("deriveSidebar: contexts without a non-transient tile, pinned sessions, dead entries skipped", () => {
	const homes = { ...createHomes(), pinned: ["s-1", "s-ghost"] };
	const ws = createWorkspace(); // one empty pane — nothing canvas-homed
	const rows = deriveSidebar(homes, board(), ws);
	assert.deepEqual(keysOf(rows), ["context:alpha", "context:beta", "session:s-1"]);
	const pin = rows.find((row) => row.key === "session:s-1");
	assert.equal(pin.kind, "session");
	assert.equal(pin.contextId, "alpha");
	assert.equal(pin.open, false);
	// s-ghost exists in no context: skipped, not rendered.
	assert.ok(!rows.some((row) => row.key === "session:s-ghost"));
});

test("deriveSidebar: canvas-homed contexts leave the sidebar; transient-open ones stay as stubs", () => {
	let homes = createHomes();
	let ws = createWorkspace();
	ws = setPaneScreen(ws, ws.panes[0].id, CTX_A); // alpha HOMED on canvas (non-transient)
	ws = addPane(ws, CTX_B);
	homes = { ...homes, transientPaneId: ws.panes[1].id }; // beta OPEN as transient
	const rows = deriveSidebar(homes, board(), ws);
	assert.ok(!rows.some((row) => row.key === "context:alpha"), "canvas-homed: no handle");
	const beta = rows.find((row) => row.key === "context:beta");
	assert.ok(beta, "transient-open element keeps its handle");
	assert.equal(beta.open, true, "…rendered as a stub (open flag)");
});

test("deriveSidebar: order memory wins, unknown keys append in payload order", () => {
	const homes = { ...createHomes(), order: ["context:beta", "context:missing"] };
	const rows = deriveSidebar(homes, board(), createWorkspace());
	assert.deepEqual(keysOf(rows), ["context:beta", "context:alpha"]);
});

test("openTransient prefers an empty pane and marks it transient + focused", () => {
	const ws0 = createWorkspace();
	const { homes, ws, paneId } = openTransient(createHomes(), ws0, CTX_A);
	assert.equal(paneId, ws0.panes[0].id, "the empty pane is reused, not split");
	assert.equal(ws.panes.length, 1);
	assert.deepEqual(ws.panes[0].screenState, CTX_A);
	assert.equal(ws.focusedId, paneId);
	assert.equal(homes.transientPaneId, paneId);
});

test("openTransient on an already-visible subject only focuses; homes identity", () => {
	const homes0 = createHomes();
	let ws0 = createWorkspace();
	ws0 = setPaneScreen(ws0, "p1", CTX_A);
	ws0 = addPane(ws0, SES_1);
	ws0 = focusPane(ws0, "p1");
	const { homes, ws, paneId } = openTransient(homes0, ws0, { ...SES_1 });
	assert.equal(homes, homes0, "no transient minted for a visible subject");
	assert.equal(ws.focusedId, paneId);
	assert.deepEqual(ws.panes.find((p) => p.id === paneId).screenState, SES_1);
});

test("openTransient reuses the existing transient slot (preview-tab swap)", () => {
	let state = openTransient(createHomes(), createWorkspace(), CTX_A);
	const slot = state.paneId;
	state = openTransient(state.homes, state.ws, SES_2);
	assert.equal(state.paneId, slot, "same slot, new subject");
	assert.equal(state.ws.panes.length, 1);
	assert.deepEqual(state.ws.panes[0].screenState, SES_2);
	assert.equal(state.homes.transientPaneId, slot);
});

test("openTransient splits below cap, and at cap takes over the focused pane", () => {
	let homes = createHomes();
	let ws = createWorkspace();
	ws = setPaneScreen(ws, "p1", CTX_A); // homed — no transient, no empty pane
	({ homes, ws } = (() => {
		const r = openTransient(homes, ws, SES_1);
		return r;
	})());
	assert.equal(ws.panes.length, 2, "no empty/transient pane → split");
	assert.equal(homes.transientPaneId, ws.panes[1].id);
	// Promote it, fill to cap, then open something new: the focused pane is taken over.
	homes = promotePane(homes, ws, ws.panes[1].id);
	ws = addPane(ws, CTX_B);
	ws = addPane(ws, SES_2); // 4 panes, all homed
	const focused = ws.focusedId;
	const r = openTransient(homes, ws, { level: "context", contextId: "gamma" });
	assert.equal(r.ws.panes.length, 4, "cap respected");
	assert.equal(r.paneId, focused, "focused pane replaced");
	assert.deepEqual(r.ws.panes.find((p) => p.id === focused).screenState, { level: "context", contextId: "gamma" });
	assert.equal(r.homes.transientPaneId, focused, "the takeover pane is the new transient");
});

test("promotePane clears the transient marker and unpins a pinned session", () => {
	let homes = { ...createHomes(), pinned: ["s-1"] };
	let ws = createWorkspace();
	({ homes, ws } = openTransient(homes, ws, SES_1));
	const promoted = promotePane(homes, ws, homes.transientPaneId);
	assert.equal(promoted.transientPaneId, null);
	assert.deepEqual(promoted.pinned, [], "canvas is its home now");
	assert.equal(promotePane(promoted, ws, "p9"), promoted, "unknown pane: identity");
});

test("parkPane on a transient view just closes it — homes untouched", () => {
	let homes = createHomes();
	let ws = createWorkspace();
	ws = setPaneScreen(ws, "p1", CTX_A);
	({ homes, ws } = openTransient(homes, ws, SES_1));
	const parked = parkPane(homes, ws, homes.transientPaneId);
	assert.equal(parked.ws.panes.length, 1);
	assert.deepEqual(parked.homes.pinned, [], "a browse view never pins");
	assert.equal(parked.homes.transientPaneId, null);
});

test("parkPane on a homed session tile pins it (close = go home to the sidebar)", () => {
	let ws = createWorkspace();
	ws = setPaneScreen(ws, "p1", CTX_A);
	ws = addPane(ws, SES_1); // homed (never marked transient)
	const parked = parkPane(createHomes(), ws, ws.panes[1].id);
	assert.equal(parked.ws.panes.length, 1);
	assert.deepEqual(parked.homes.pinned, ["s-1"]);
	const rows = deriveSidebar(parked.homes, board(), parked.ws);
	assert.ok(rows.some((row) => row.key === "session:s-1"), "parked session has a handle");
});

test("parkPane on a homed context tile returns it to the sidebar (derived membership)", () => {
	let ws = createWorkspace();
	ws = setPaneScreen(ws, "p1", CTX_B);
	ws = addPane(ws, CTX_A);
	const parked = parkPane(createHomes(), ws, ws.panes[1].id);
	assert.deepEqual(parked.homes.pinned, [], "contexts never pin — membership is derived");
	const rows = deriveSidebar(parked.homes, board(), parked.ws);
	assert.ok(rows.some((row) => row.key === "context:alpha"));
	assert.ok(!rows.some((row) => row.key === "context:beta"), "beta still homed on canvas");
});

test("parkPane on the last pane swaps to the empty subject — never zero panes", () => {
	let ws = createWorkspace();
	ws = setPaneScreen(ws, "p1", CTX_A);
	const parked = parkPane(createHomes(), ws, "p1");
	assert.equal(parked.ws.panes.length, 1);
	assert.deepEqual(parked.ws.panes[0].screenState, EMPTY);
	const rows = deriveSidebar(parked.homes, board(), parked.ws);
	assert.ok(rows.some((row) => row.key === "context:alpha"), "element went home, not lost");
});

test("moveHomeToCanvas adds a NON-transient tile and unpins sessions", () => {
	let homes = { ...createHomes(), pinned: ["s-1"] };
	let ws = createWorkspace();
	ws = setPaneScreen(ws, "p1", CTX_A);
	const moved = moveHomeToCanvas(homes, ws, SES_1);
	assert.equal(moved.ws.panes.length, 2);
	assert.deepEqual(moved.homes.pinned, []);
	assert.equal(moved.homes.transientPaneId, null, "a drag homes it — not a preview");
	// Cap-full: the focused pane is replaced, still non-transient.
	let full = moved.ws;
	full = addPane(full, CTX_B);
	full = addPane(full, SES_2);
	const focused = full.focusedId;
	const replaced = moveHomeToCanvas(moved.homes, full, { level: "context", contextId: "gamma" });
	assert.equal(replaced.ws.panes.length, 4);
	assert.deepEqual(replaced.ws.panes.find((p) => p.id === focused).screenState, { level: "context", contextId: "gamma" });
	assert.equal(replaced.homes.transientPaneId, null);
	// Already visible: identity on both.
	assert.equal(moveHomeToCanvas(replaced.homes, replaced.ws, { level: "context", contextId: "gamma" }).ws, replaced.ws);
});

test("normalizeHomes prunes dead entries and dangling transient; identity when clean", () => {
	const ws = createWorkspace();
	const dirty = { v: 1, order: ["context:alpha", "context:gone", "session:s-dead"], pinned: ["s-1", "s-dead"], transientPaneId: "p9" };
	const clean = normalizeHomes(dirty, board(), ws);
	assert.deepEqual(clean.order, ["context:alpha"]);
	assert.deepEqual(clean.pinned, ["s-1"]);
	assert.equal(clean.transientPaneId, null, "no pane p9 in the workspace");
	assert.equal(normalizeHomes(clean, board(), ws), clean, "clean input: identity");
});

test("serialize → restore round-trips; garbage rejected shape-by-shape", () => {
	let homes = { ...createHomes(), order: ["context:alpha"], pinned: ["s-1"], transientPaneId: "p2" };
	assert.deepEqual(restoreHomes(JSON.parse(JSON.stringify(serializeHomes(homes)))), homes);
	assert.equal(restoreHomes(null), null);
	assert.equal(restoreHomes({ v: 2 }), null);
	const repaired = restoreHomes({ v: 1, order: ["context:alpha", 7, ""], pinned: ["s-1", null], transientPaneId: 3 });
	assert.deepEqual(repaired, { v: 1, order: ["context:alpha"], pinned: ["s-1"], transientPaneId: null });
});
