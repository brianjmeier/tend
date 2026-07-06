import assert from "node:assert/strict";
import test from "node:test";
import {
	createCanvas,
	fitView,
	moveContext,
	packMeasured,
	panTo,
	placeContexts,
	pruneContexts,
	readingOrder,
	restoreCanvas,
	serializeCanvas,
	zoomTo,
	PLACE_SIZE,
} from "../packages/core/src/canvas-layout.js";

// Ticket 001 — the pure model behind the spatial context surface: positions,
// packing, view clamps, reading order, persistence. Mutators return the SAME
// object on any no-op (the pane-layout identity idiom).

const CTX = (id) => ({ id });

test("createCanvas starts empty at origin, 1x", () => {
	const c = createCanvas();
	assert.deepEqual(c, { v: 1, positions: {}, view: { x: 0, y: 0, z: 1 } });
});

test("placeContexts packs new contexts deterministically without overlap", () => {
	let c = createCanvas();
	c = placeContexts(c, [CTX("a"), CTX("b"), CTX("c"), CTX("d")]);
	const ids = Object.keys(c.positions);
	assert.deepEqual(ids.sort(), ["a", "b", "c", "d"]);
	// Distinct slots, row-major over 2 packing columns: a b on row 0, c d row 1.
	assert.deepEqual(c.positions.a, { x: 0, y: 0 });
	assert.equal(c.positions.b.y, 0);
	assert.equal(c.positions.c.x, 0);
	assert.ok(c.positions.c.y > 0);
	assert.deepEqual(c.positions.d, { x: c.positions.b.x, y: c.positions.c.y });
	// Determinism + identity when everything is already placed.
	assert.equal(placeContexts(c, [CTX("a"), CTX("d")]), c);
	// Saved positions are never re-packed.
	const moved = moveContext(c, "a", 900, 900);
	const replaced = placeContexts(moved, [CTX("a"), CTX("e")]);
	assert.deepEqual(replaced.positions.a, { x: 900, y: 900 });
	// e takes a slot that collides with nothing — including moved a.
	for (const other of ["a", "b", "c", "d"]) {
		const p = replaced.positions[other];
		const e = replaced.positions.e;
		assert.ok(
			Math.abs(p.x - e.x) >= PLACE_SIZE.w || Math.abs(p.y - e.y) >= PLACE_SIZE.h,
			`e must not overlap ${other}`,
		);
	}
});

test("packMeasured stacks measured heights into the shortest column", () => {
	let c = createCanvas();
	c = packMeasured(c, [
		{ id: "tall", h: 600 },
		{ id: "short", h: 100 },
		{ id: "next", h: 100 },
	]);
	assert.deepEqual(c.positions.tall, { x: 0, y: 0 });
	assert.equal(c.positions.short.y, 0, "short starts column 2");
	assert.ok(c.positions.short.x > 0);
	// next lands under short (col 2 is shorter than col 1's 600).
	assert.equal(c.positions.next.x, c.positions.short.x);
	assert.ok(c.positions.next.y >= 100);
	assert.equal(packMeasured(c, [{ id: "tall", h: 600 }, { id: "short", h: 100 }, { id: "next", h: 100 }]), c, "same items → identity");
});

test("moveContext clamps and is identity on no-ops", () => {
	let c = placeContexts(createCanvas(), [CTX("a")]);
	assert.equal(moveContext(c, "a", 0, 0), c, "same coords → identity");
	assert.equal(moveContext(c, "", 5, 5), c, "empty id → identity");
	assert.equal(moveContext(c, "a", Number.NaN, 5), c, "non-finite → identity");
	c = moveContext(c, "a", 10.5, -20);
	assert.deepEqual(c.positions.a, { x: 10.5, y: -20 });
	c = moveContext(c, "a", 1e9, -1e9);
	assert.deepEqual(c.positions.a, { x: 100000, y: -100000 }, "world clamp");
});

test("pruneContexts drops positions for razed contexts, identity otherwise", () => {
	let c = placeContexts(createCanvas(), [CTX("a"), CTX("b")]);
	assert.equal(pruneContexts(c, [CTX("a"), CTX("b")]), c);
	c = pruneContexts(c, [CTX("b")]);
	assert.deepEqual(Object.keys(c.positions), ["b"]);
});

test("panTo / zoomTo clamp and keep the anchor point fixed", () => {
	let c = createCanvas();
	assert.equal(panTo(c, 0, 0), c);
	c = panTo(c, -40, 60);
	assert.deepEqual(c.view, { x: -40, y: 60, z: 1 });
	assert.equal(zoomTo(c, 9, 0, 0).view.z, 1.5, "zoom clamps high");
	assert.equal(zoomTo(c, 0.01, 0, 0).view.z, 0.5, "zoom clamps low");
	assert.equal(zoomTo(c, 1), c, "same zoom after clamp → identity");
	// Anchor invariance: the world point under (ax, ay) stays under it.
	const ax = 200;
	const ay = 100;
	const before = c.view;
	const worldX = (ax - before.x) / before.z;
	const after = zoomTo(c, 1.25, ax, ay).view;
	assert.ok(Math.abs((ax - after.x) / after.z - worldX) < 1e-9);
});

test("fitView frames all places, never zooms past 1x, centers empties at origin", () => {
	let c = placeContexts(createCanvas(), [CTX("a"), CTX("b"), CTX("c"), CTX("d")]);
	const fitted = fitView(c, [CTX("a"), CTX("b"), CTX("c"), CTX("d")], { width: 800, height: 600 });
	assert.ok(fitted.view.z <= 1 && fitted.view.z >= 0.5);
	// Every place's nominal rect lands inside the viewport.
	for (const id of ["a", "b", "c", "d"]) {
		const p = fitted.positions[id];
		const sx = p.x * fitted.view.z + fitted.view.x;
		const sy = p.y * fitted.view.z + fitted.view.y;
		assert.ok(sx >= 0 && sy >= 0, `${id} inside top-left`);
		assert.ok(sx + PLACE_SIZE.w * fitted.view.z <= 800 && sy + PLACE_SIZE.h * fitted.view.z <= 600, `${id} inside bottom-right`);
	}
	assert.deepEqual(fitView(createCanvas(), [], { width: 800, height: 600 }).view, { x: 0, y: 0, z: 1 });
	// A tiny viewport clamps to the interactive floor by default, but a
	// read-only projection may pass a lower floor and truly fit.
	const tiny = fitView(c, [CTX("a"), CTX("b"), CTX("c"), CTX("d")], { width: 200, height: 150 });
	assert.equal(tiny.view.z, 0.5);
	const proj = fitView(c, [CTX("a"), CTX("b"), CTX("c"), CTX("d")], { width: 200, height: 150 }, 0.1);
	assert.ok(proj.view.z < 0.5 && proj.view.z >= 0.1);
});

test("readingOrder sweeps row-major with banded rows; unpositioned trail", () => {
	let c = createCanvas();
	c = moveContext(c, "left", 0, 10);
	c = moveContext(c, "right", 500, 0); // same band despite y jitter
	c = moveContext(c, "below", 20, 400);
	const ordered = readingOrder(c, [CTX("below"), CTX("nowhere"), CTX("right"), CTX("left")]);
	assert.deepEqual(ordered.map((x) => x.id), ["left", "right", "below", "nowhere"]);
});

test("canvas persistence round-trips; restore sanitizes exact-shape-or-nothing", () => {
	let c = placeContexts(createCanvas(), [CTX("a"), CTX("b")]);
	c = moveContext(c, "a", 42, -7);
	c = zoomTo(panTo(c, 5, 6), 0.75);
	assert.deepEqual(restoreCanvas(serializeCanvas(c)), c);
	assert.equal(restoreCanvas(null), null);
	assert.equal(restoreCanvas({ v: 2 }), null);
	const repaired = restoreCanvas({
		v: 1,
		positions: { good: { x: 1, y: 2 }, bad: { x: "NaN" }, far: { x: 1e9, y: 0 } },
		view: { x: 0, y: 0, z: 99 },
	});
	assert.deepEqual(repaired.positions.good, { x: 1, y: 2 });
	assert.equal(repaired.positions.bad, undefined);
	assert.equal(repaired.positions.far.x, 100000, "restored coords clamp");
	assert.equal(repaired.view.z, 1.5, "restored zoom clamps");
	assert.deepEqual(restoreCanvas({ v: 1 }), { v: 1, positions: {}, view: { x: 0, y: 0, z: 1 } });
});
