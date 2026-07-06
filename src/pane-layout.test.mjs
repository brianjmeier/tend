import assert from "node:assert/strict";
import test from "node:test";
import {
	createWorkspace,
	addPane,
	closePane,
	findPaneBySubject,
	focusPane,
	layoutFor,
	paneSubject,
	restoreWorkspace,
	serializeWorkspace,
	setPaneScreen,
	swapPanes,
} from "../packages/core/src/pane-layout.js";

// Fractal slice 7 — the pure pane model behind the multiplexer (design rule
// 5): 1-4 panes, each owning ONE screen-model state; never zero panes.

// {level:"board"} retired (ticket 025): a fresh workspace starts on the
// empty/composer tile, and board carries no subject anymore.
const EMPTY = { level: "empty" };
const ISLAND = { level: "context", contextId: "busy" };
const ISLAND2 = { level: "context", contextId: "other" };

test("workspace starts as a single empty pane, focused", () => {
	const ws = createWorkspace();
	assert.equal(ws.panes.length, 1);
	assert.deepEqual(ws.panes[0].screenState, EMPTY);
	assert.equal(ws.focusedId, ws.panes[0].id);
});

test("addPane opens the target screen in a new focused pane, capped at 4", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	assert.equal(ws.panes.length, 2);
	assert.deepEqual(ws.panes[1].screenState, ISLAND);
	assert.equal(ws.focusedId, ws.panes[1].id);
	ws = addPane(ws, ISLAND2);
	ws = addPane(ws, { level: "context", contextId: "third" });
	const full = addPane(ws, { level: "context", contextId: "fourth" });
	assert.equal(full, ws, "cap 4: identity, no fifth pane");
});

test("pane ids are unique and stable across closes", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	ws = addPane(ws, ISLAND2);
	const ids = ws.panes.map((p) => p.id);
	assert.equal(new Set(ids).size, 3);
	const survivor = ws.panes[0].id;
	ws = closePane(ws, ws.panes[1].id);
	ws = addPane(ws, { level: "context", contextId: "third" });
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

test("swapPanes exchanges grid positions; focus and screens ride along (024 slice 4)", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	ws = addPane(ws, ISLAND2);
	const [a, b, c] = ws.panes.map((p) => p.id);
	const focused = ws.focusedId;
	const swapped = swapPanes(ws, a, c);
	assert.deepEqual(swapped.panes.map((p) => p.id), [c, b, a]);
	assert.equal(swapped.focusedId, focused, "focus follows the pane id, not the slot");
	assert.deepEqual(swapped.panes[0].screenState, ISLAND2, "screens ride with their pane");
	assert.equal(swapPanes(ws, a, a), ws, "self-swap: identity");
	assert.equal(swapPanes(ws, a, "nope"), ws, "unknown id: identity");
});

test("serialize → restore round-trips a workspace (024 slice 5)", () => {
	let ws = createWorkspace();
	ws = addPane(ws, ISLAND);
	ws = addPane(ws, { level: "session", contextId: "busy", sessionId: "s9" });
	ws = focusPane(ws, ws.panes[1].id);
	const restored = restoreWorkspace(JSON.parse(JSON.stringify(serializeWorkspace(ws))));
	assert.deepEqual(restored, ws);
});

test("restoreWorkspace rejects garbage and repairs the salvageable (024 slice 5)", () => {
	assert.equal(restoreWorkspace(null), null);
	assert.equal(restoreWorkspace({ v: 2, panes: [] }), null);
	// No primary p1 → unsalvageable (it hosts the renderer's singletons).
	assert.equal(restoreWorkspace({ v: 1, seq: 3, focusedId: "p2", panes: [{ id: "p2", screenState: EMPTY }] }), null);
	// Bad panes are dropped; unknown focus falls to p1; seq never sinks below
	// the highest live id.
	const repaired = restoreWorkspace({
		v: 1,
		seq: 0,
		focusedId: "gone",
		panes: [
			{ id: "p1", screenState: EMPTY },
			{ id: "p1", screenState: EMPTY }, // duplicate id
			{ id: "junk", screenState: EMPTY }, // bad id
			{ id: "p7", screenState: { level: "context" } }, // context without id
			{ id: "p3", screenState: { level: "context", contextId: "busy" } },
		],
	});
	assert.deepEqual(repaired.panes.map((p) => p.id), ["p1", "p3"]);
	assert.equal(repaired.focusedId, "p1");
	assert.equal(repaired.seq, 3);
	// Over-cap input truncates to 4 (distinct subjects — dups are dropped earlier).
	const five = restoreWorkspace({
		v: 1,
		seq: 9,
		focusedId: "p1",
		panes: ["p1", "p2", "p3", "p4", "p5"].map((id, ix) => ({
			id,
			screenState: ix === 0 ? EMPTY : { level: "context", contextId: `isle-${ix}` },
		})),
	});
	assert.equal(five.panes.length, 4);
});

test("restoreWorkspace accepts pre-rename island states and restores them canonical", () => {
	// A workspace persisted before the island→context rename: level "island"
	// with islandId keys. Restore maps it to the canonical context shape; the
	// next persist writes it back in the new vocabulary.
	const restored = restoreWorkspace({
		v: 1,
		seq: 3,
		focusedId: "p2",
		panes: [
			{ id: "p1", screenState: { level: "island", islandId: "busy" } },
			{ id: "p2", screenState: { level: "session", islandId: "busy", sessionId: "s-1" } },
		],
	});
	assert.deepEqual(restored.panes[0].screenState, { level: "context", contextId: "busy" });
	assert.deepEqual(restored.panes[1].screenState, { level: "session", contextId: "busy", sessionId: "s-1" });
	assert.equal(restored.focusedId, "p2");
});

test("layoutFor maps pane count to the locked grid keys", () => {
	assert.equal(layoutFor(1), "full");
	assert.equal(layoutFor(2), "vertical");
	assert.equal(layoutFor(3), "main-stacked");
	assert.equal(layoutFor(4), "grid");
});

test("paneSubject identifies by subject, not breadcrumb", () => {
	// {level:"empty"} (composer) and the retired board carry no subject.
	assert.equal(paneSubject(EMPTY), null);
	assert.equal(paneSubject({ level: "board" }), null);
	assert.equal(paneSubject(ISLAND), "context:busy");
	// A session that moved contexts keeps its identity — contextId is context.
	assert.equal(
		paneSubject({ level: "session", contextId: "busy", sessionId: "s1" }),
		paneSubject({ level: "session", contextId: "working", sessionId: "s1" }),
	);
	assert.equal(paneSubject(null), null);
	assert.equal(paneSubject({ level: "context" }), null);
});

test("restoreWorkspace drops secondaries duplicating a secondary's subject, keeps a primary mirror", () => {
	const session = { level: "session", contextId: "busy", sessionId: "s1" };
	const restored = restoreWorkspace({
		v: 1,
		seq: 5,
		focusedId: "p1",
		panes: [
			{ id: "p1", screenState: session },
			{ id: "p2", screenState: session }, // mirrors the primary — legal (⧉)
			{ id: "p3", screenState: ISLAND },
			{ id: "p4", screenState: { level: "context", contextId: "busy" } }, // dup of p3
		],
	});
	assert.deepEqual(restored.panes.map((p) => p.id), ["p1", "p2", "p3"]);
});

test("findPaneBySubject: one tile per subject, excludes on request", () => {
	let ws = createWorkspace(); // p1 empty (no subject)
	const primary = { level: "session", contextId: "busy", sessionId: "s1" };
	ws = setPaneScreen(ws, "p1", primary); // p1 now hosts the primary session
	ws = addPane(ws, ISLAND); // p2
	ws = addPane(ws, { level: "session", contextId: "busy", sessionId: "s2" }); // p3
	assert.equal(findPaneBySubject(ws, { level: "context", contextId: "busy" })?.id, "p2");
	// Same session under a different contextId still matches (subject = sessionId).
	assert.equal(findPaneBySubject(ws, { level: "session", contextId: "working", sessionId: "s2" })?.id, "p3");
	assert.equal(findPaneBySubject(ws, primary)?.id, "p1");
	// Excluding the primary lets the session screen's ⧉ mirror it into a tile.
	assert.equal(findPaneBySubject(ws, primary, ["p1"]), null);
	assert.equal(findPaneBySubject(ws, { level: "context", contextId: "reviewers" }), null);
	assert.equal(findPaneBySubject(ws, { level: "context" }), null, "no subject never matches");
});
