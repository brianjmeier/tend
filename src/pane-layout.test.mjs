import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspace, addPane, closePane, focusPane, layoutFor } from "../packages/core/src/pane-layout.js";

// Fractal slice 7 — the pure pane model behind the multiplexer (design rule
// 5): 1-4 panes, each owning ONE screen-model state; never zero panes.

const BOARD = { level: "board" };
const ISLAND = { level: "island", islandId: "busy" };

test("workspace starts as a single board pane, focused", () => {
	const ws = createWorkspace();
	assert.equal(ws.panes.length, 1);
	assert.deepEqual(ws.panes[0].screenState, BOARD);
	assert.equal(ws.focusedId, ws.panes[0].id);
});

test("addPane opens the target screen in a new focused pane, capped at 4", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	assert.equal(ws.panes.length, 2);
	assert.deepEqual(ws.panes[1].screenState, ISLAND);
	assert.equal(ws.focusedId, ws.panes[1].id);
	ws = addPane(ws, BOARD);
	ws = addPane(ws, ISLAND);
	const full = addPane(ws, BOARD);
	assert.equal(full, ws, "cap 4: identity, no fifth pane");
});

test("pane ids are unique and stable across closes", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	ws = addPane(ws, BOARD);
	const ids = ws.panes.map((p) => p.id);
	assert.equal(new Set(ids).size, 3);
	const survivor = ws.panes[0].id;
	ws = closePane(ws, ws.panes[1].id);
	ws = addPane(ws, ISLAND);
	assert.equal(new Set(ws.panes.map((p) => p.id)).size, 3, "reused slots still unique");
	assert.equal(ws.panes[0].id, survivor);
});

test("closePane refocuses a neighbor and never reaches zero panes", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	const [first, second] = ws.panes;
	assert.equal(ws.focusedId, second.id);
	ws = closePane(ws, second.id);
	assert.equal(ws.panes.length, 1);
	assert.equal(ws.focusedId, first.id);
	const still = closePane(ws, first.id);
	assert.equal(still, ws, "last pane can't close: identity");
	// closing an unfocused pane keeps the current focus
	let ws2 = addPane(ws, ISLAND);
	const focused = ws2.focusedId;
	ws2 = closePane(ws2, ws2.panes[0].id);
	assert.equal(ws2.focusedId, focused);
});

test("focusPane moves focus only to a real pane", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	const target = ws.panes[0].id;
	ws = focusPane(ws, target);
	assert.equal(ws.focusedId, target);
	assert.equal(focusPane(ws, "nope"), ws, "unknown id: identity");
	assert.equal(focusPane(ws, target), ws, "already focused: identity");
});

test("layoutFor maps pane count to the locked grid keys", () => {
	assert.equal(layoutFor(1), "full");
	assert.equal(layoutFor(2), "vertical");
	assert.equal(layoutFor(3), "main-stacked");
	assert.equal(layoutFor(4), "grid");
});
