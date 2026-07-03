import assert from "node:assert/strict";
import test from "node:test";
import {
	TIMINGS,
	morphToneFor,
	descentFrames,
	ascentFrames,
} from "../packages/core/src/morph-rects.js";

// Fractal slice 6 — the pure half of the morph choreography (v4.2 rule 2:
// "the morph IS the element"). The DOM half (runMorph/holdForMorph) is lifted
// from the prototype and QC'd visually; this locks the geometry, tone
// composition, and timing constants it flies with.

const rect = (left, top, width, height) => ({ left, top, width, height });

test("timing constants match the locked v4.2 choreography", () => {
	assert.equal(TIMINGS.FLIGHT_MS, 340);
	assert.equal(TIMINGS.REVEAL_MS, 160);
	assert.equal(TIMINGS.FALLBACK_MS, 400);
});

test("morphToneFor maps subject state to a solid card tone", () => {
	assert.equal(morphToneFor("failed"), "bad");
	assert.equal(morphToneFor("waiting"), "warn");
	assert.equal(morphToneFor("working"), "ok");
	assert.equal(morphToneFor("idle"), "");
	assert.equal(morphToneFor("done"), "");
	assert.equal(morphToneFor(undefined), "");
});

test("descent grows the clicked box into the WHOLE pane body", () => {
	const source = rect(40, 120, 360, 27);
	const pane = rect(0, 40, 1440, 860);
	const frames = descentFrames({ source, target: pane, tone: "bad" });
	assert.deepEqual(frames.start, { left: 40, top: 120, width: 360, height: 27 });
	assert.deepEqual(frames.end, { left: 0, top: 40, width: 1440, height: 860 });
	// Descent flyers are grow-mode: title top-left, solid card, tone class.
	assert.equal(frames.className, "morph bad grow");
	assert.equal(descentFrames({ source, target: pane }).className, "morph grow");
});

test("ascent shrinks the screen back into its origin row (no grow mode)", () => {
	const screen = rect(0, 40, 1440, 860);
	const row = rect(40, 320, 360, 27);
	const frames = ascentFrames({ source: screen, target: row, tone: "ok" });
	assert.deepEqual(frames.start, { left: 0, top: 40, width: 1440, height: 860 });
	assert.deepEqual(frames.end, { left: 40, top: 320, width: 360, height: 27 });
	assert.equal(frames.className, "morph ok");
	assert.equal(ascentFrames({ source: screen, target: row }).className, "morph");
});

test("frames tolerate DOMRect-like inputs and never mutate them", () => {
	const source = Object.freeze(rect(1.5, 2.25, 300.75, 27.5));
	const target = Object.freeze(rect(0, 0, 100, 100));
	const frames = descentFrames({ source, target, tone: "warn" });
	// Fractional client rects pass through untouched — the DOM layer rounds
	// via CSS px strings, not the math.
	assert.equal(frames.start.left, 1.5);
	assert.equal(frames.start.height, 27.5);
	assert.deepEqual(Object.keys(frames).sort(), ["className", "end", "start"]);
});
