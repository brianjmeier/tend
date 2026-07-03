// Fractal slice 6 — the pure half of the morph choreography (v4.2 design rule 2:
// "the morph IS the element"). The DOM half (runMorph / holdForMorph in main.js)
// is lifted from the interactive prototype and QC'd visually; this module owns the
// geometry, tone composition, and timing constants that flight flies with, so they
// are testable in isolation with no DOM.
//
// Descent (a clicked box grows into the WHOLE destination pane): the flyer starts
// at the clicked source rect and ends at the destination screen's body rect, in
// grow mode (title top-left, solid card). Ascent (a screen shrinks back into its
// origin row): the flyer starts at the leaving screen rect and ends at the row
// rect, no grow mode. Rects are plain { left, top, width, height } — the same
// shape a DOMRect exposes — and pass through untouched (no rounding, no mutation);
// the DOM layer rounds via CSS px strings, not here.

// The locked v4.2 flight timings. FLIGHT_MS drives the left/top/width/height
// transition; REVEAL_MS the .hero-in fade of the real element once the flyer
// lands; FALLBACK_MS the setTimeout that lands the flight if transitionend never
// fires (a suppressed or interrupted transition must still reveal the screen).
export const TIMINGS = Object.freeze({ FLIGHT_MS: 340, REVEAL_MS: 160, FALLBACK_MS: 400 });

// State → morph tone: a solid card whose border edge reads the subject's state.
// failed = bad (red), waiting = warn (amber), working = ok (green); everything
// calm (idle / done / unknown) flies as a plain neutral card ("").
export function morphToneFor(state) {
	if (state === "failed") return "bad";
	if (state === "waiting") return "warn";
	if (state === "working") return "ok";
	return "";
}

// Copy a rect's four geometry fields into a fresh plain object — never mutate the
// caller's (possibly frozen) DOMRect, and never carry stray fields onto the frame.
function rectOf(r) {
	return { left: r.left, top: r.top, width: r.width, height: r.height };
}

// The morph class string: always "morph", plus the tone when present, plus a
// trailing marker ("grow" on descent) — joined so no double spaces leak in.
function classOf(tone, marker) {
	return ["morph", tone, marker].filter(Boolean).join(" ");
}

// Descent: the clicked box (source) grows into the WHOLE destination pane body
// (target), in grow mode.
export function descentFrames({ source, target, tone = "" }) {
	return { start: rectOf(source), end: rectOf(target), className: classOf(tone, "grow") };
}

// Ascent: the leaving screen (source) shrinks back into its origin row (target),
// no grow mode.
export function ascentFrames({ source, target, tone = "" }) {
	return { start: rectOf(source), end: rectOf(target), className: classOf(tone, "") };
}
