// Slice 13 of the reimagine-tend plan: app/board-layout.js — operator-arranged
// context order, persisted. State-over-position doctrine (the locked literal
// model): the arrangement carries NO meaning — it is operator comfort only, so
// the mechanism is a saved id order applied at render, never a semantic layout.
// (Full pan/zoom canvas stays deliberately out — the Rail + narration deliver
// ticket 001's purpose; this reshaping is flagged for Brian in the plan.)

import assert from "node:assert/strict";
import test from "node:test";
import { moveContextInOrder, orderContexts } from "../packages/core/src/board-layout.js";

const contexts = (ids) => ids.map((id) => ({ id, name: id }));

test("saved order wins; unknown contexts append in natural order; stale ids are ignored", () => {
	const ordered = orderContexts(contexts(["a", "b", "c", "d"]), ["c", "a", "ghost"]);
	assert.deepEqual(
		ordered.map((context) => context.id),
		["c", "a", "b", "d"],
	);
});

test("no saved order is a no-op; garbage input never throws", () => {
	assert.deepEqual(
		orderContexts(contexts(["a", "b"]), undefined).map((c) => c.id),
		["a", "b"],
	);
	assert.deepEqual(orderContexts(null, ["a"]), []);
	assert.deepEqual(
		orderContexts(contexts(["a"]), "not-an-array").map((c) => c.id),
		["a"],
	);
});

test("moveContextInOrder produces the full explicit order for persistence", () => {
	const current = contexts(["a", "b", "c", "d"]);
	assert.deepEqual(moveContextInOrder(current, [], "d", "b"), ["a", "d", "b", "c"]);
	assert.deepEqual(moveContextInOrder(current, ["c", "a", "b", "d"], "a", "d"), ["c", "b", "a", "d"]);
	// Dropping a card onto itself or an unknown target changes nothing.
	assert.deepEqual(moveContextInOrder(current, [], "a", "a"), ["a", "b", "c", "d"]);
	assert.deepEqual(moveContextInOrder(current, [], "ghost", "b"), ["a", "b", "c", "d"]);
});
