// Canvas layout — the pure model behind the spatial context surface (ticket 001,
// docs/proposals/spatial-canvas.md). Contexts are PLACES with persisted {x,y}
// coordinates on a pannable, mildly zoomable world; the view is {x,y,z} (screen
// translate + scale). Core decides what a layout IS — packing, clamps, reading
// order, (de)serialization; the renderer owns the medium (localStorage per
// profile) and the input math.
//
// Positions are view comfort, never truth: they live beside the board state,
// keyed by context id, and a context without a saved position gets a
// deterministic packed slot. All mutators follow the pane-layout idiom:
// identity (the SAME object back) on any no-op, so callers can cheaply skip
// re-renders and persistence.

// Nominal place footprint for packing/fit. Cards render at 360px wide (the
// .ctx-card column) with variable height; packing uses a nominal height —
// approximate on purpose, the surface is a garden, not a grid.
const PLACE_W = 360;
const PLACE_H = 280;
const GAP = 24;
// Two packing columns: taller-than-wide default clusters fit typical pane
// aspect ratios at readable zoom (a 3-wide row forces fit under the 0.5 floor
// in a narrow window).
const PACK_COLS = 2;
const Z_MIN = 0.5;
const Z_MAX = 1.5;
const FIT_PAD = 48;
// Coordinates are clamped to a finite world so a bad drag/restore can't park a
// context somewhere floating-point silly.
const WORLD_MAX = 100000;

export const PLACE_SIZE = { w: PLACE_W, h: PLACE_H };

export function createCanvas() {
	return { v: 1, positions: {}, view: { x: 0, y: 0, z: 1 } };
}

function finite(n) {
	return typeof n === "number" && Number.isFinite(n);
}

function clampCoord(n) {
	return Math.max(-WORLD_MAX, Math.min(WORLD_MAX, n));
}

function clampZoom(z) {
	return Math.max(Z_MIN, Math.min(Z_MAX, z));
}

// True when a nominal place at (x,y) would overlap one at (px,py) (+gap).
function collides(x, y, px, py) {
	return Math.abs(px - x) < PLACE_W + GAP && Math.abs(py - y) < PLACE_H + GAP;
}

// Give EVERY context a position: saved ones verbatim, new ones packed into the
// first free cell of a row-major sweep (PACK_COLS columns from the origin) that
// doesn't collide with any occupied position. Deterministic for a given
// (layout, contexts) pair. Identity when nothing needed placing.
export function placeContexts(layout, contexts) {
	const list = Array.isArray(contexts) ? contexts : [];
	const occupied = [];
	for (const id of Object.keys(layout.positions)) occupied.push(layout.positions[id]);
	let added = null;
	for (const context of list) {
		const id = String(context?.id ?? "");
		if (!id || layout.positions[id] || (added && added[id])) continue;
		let slot;
		for (let cell = 0; slot === undefined; cell++) {
			const x = (cell % PACK_COLS) * (PLACE_W + GAP);
			const y = Math.floor(cell / PACK_COLS) * (PLACE_H + GAP);
			if (!occupied.some((p) => collides(x, y, p.x, p.y))) slot = { x, y };
		}
		occupied.push(slot);
		added = added ?? {};
		added[id] = slot;
	}
	if (!added) return layout;
	return { ...layout, positions: { ...layout.positions, ...added } };
}

// Column-pack places using MEASURED sizes — the renderer supplies {id, h} per
// card after the first paint, because nominal packing overlaps tall cards.
// Items flow into the shortest of PACK_COLS columns in list order; deterministic
// for a given items list. Used once on a fresh canvas (no saved layout); saved
// positions are the operator's and are never re-packed after that. Identity
// when nothing moves.
export function packMeasured(layout, items) {
	const columnBottoms = Array.from({ length: PACK_COLS }, () => 0);
	let changed = false;
	const positions = { ...layout.positions };
	for (const item of Array.isArray(items) ? items : []) {
		const id = String(item?.id ?? "");
		if (!id) continue;
		const h = finite(item?.h) && item.h > 0 ? item.h : PLACE_H;
		let col = 0;
		for (let i = 1; i < columnBottoms.length; i++) if (columnBottoms[i] < columnBottoms[col]) col = i;
		const slot = { x: col * (PLACE_W + GAP), y: columnBottoms[col] };
		columnBottoms[col] += h + GAP;
		const prev = positions[id];
		if (!prev || prev.x !== slot.x || prev.y !== slot.y) {
			positions[id] = slot;
			changed = true;
		}
	}
	return changed ? { ...layout, positions } : layout;
}

// Move one place. Identity on an unknown/empty id, non-finite coords, or no
// actual movement after clamping.
export function moveContext(layout, id, x, y) {
	const key = String(id ?? "");
	if (!key || !finite(x) || !finite(y)) return layout;
	const nx = clampCoord(x);
	const ny = clampCoord(y);
	const prev = layout.positions[key];
	if (prev && prev.x === nx && prev.y === ny) return layout;
	return { ...layout, positions: { ...layout.positions, [key]: { x: nx, y: ny } } };
}

// Drop positions for contexts that no longer exist (razed contexts) so the
// persisted map doesn't grow forever. Identity when nothing was pruned.
export function pruneContexts(layout, contexts) {
	const live = new Set((Array.isArray(contexts) ? contexts : []).map((c) => String(c?.id ?? "")));
	const keys = Object.keys(layout.positions);
	const keep = keys.filter((key) => live.has(key));
	if (keep.length === keys.length) return layout;
	const positions = {};
	for (const key of keep) positions[key] = layout.positions[key];
	return { ...layout, positions };
}

export function panTo(layout, x, y) {
	if (!finite(x) || !finite(y)) return layout;
	if (layout.view.x === x && layout.view.y === y) return layout;
	return { ...layout, view: { x, y, z: layout.view.z } };
}

// Zoom about a screen-space anchor (ax, ay) — the world point under the anchor
// stays put. Clamped to [0.5, 1.5]; identity when the clamp lands on the
// current zoom.
export function zoomTo(layout, z, ax = 0, ay = 0) {
	if (!finite(z) || !finite(ax) || !finite(ay)) return layout;
	const nz = clampZoom(z);
	const { x, y, z: oz } = layout.view;
	if (nz === oz) return layout;
	return {
		...layout,
		view: { x: ax - ((ax - x) / oz) * nz, y: ay - ((ay - y) / oz) * nz, z: nz },
	};
}

// A view that frames every positioned place inside viewport {width, height}.
// Nominal footprints + padding; zoom never exceeds 1 (fit zooms OUT to show
// everything, it doesn't blow a lone card up). No places → origin at 1×.
// `minZ` lets a READ-ONLY projection (a board tile) fit below the interactive
// floor — a small tile showing the whole surface beats a clipped one.
export function fitView(layout, contexts, viewport, minZ = Z_MIN) {
	const w = finite(viewport?.width) ? viewport.width : 0;
	const h = finite(viewport?.height) ? viewport.height : 0;
	const ids = (Array.isArray(contexts) ? contexts : [])
		.map((c) => String(c?.id ?? ""))
		.filter((id) => id && layout.positions[id]);
	if (!ids.length || w <= 0 || h <= 0) return { ...layout, view: { x: 0, y: 0, z: 1 } };
	const xs = ids.map((id) => layout.positions[id].x);
	const ys = ids.map((id) => layout.positions[id].y);
	const x0 = Math.min(...xs) - FIT_PAD;
	const y0 = Math.min(...ys) - FIT_PAD;
	const x1 = Math.max(...xs) + PLACE_W + FIT_PAD;
	const y1 = Math.max(...ys) + PLACE_H + FIT_PAD;
	const floor = finite(minZ) && minZ > 0 ? minZ : Z_MIN;
	const z = Math.max(floor, Math.min(1, w / (x1 - x0), h / (y1 - y0)));
	const view = {
		x: (w - (x1 - x0) * z) / 2 - x0 * z,
		y: (h - (y1 - y0) * z) / 2 - y0 * z,
		z,
	};
	if (view.x === layout.view.x && view.y === layout.view.y && view.z === layout.view.z) return layout;
	return { ...layout, view };
}

// The spatial reading order: places sorted row-major (bands of half a place
// height absorb ragged rows), unpositioned contexts last in payload order.
// This is the sidebar's order derivation — one arrangement, two projections.
export function readingOrder(layout, contexts) {
	const list = Array.isArray(contexts) ? contexts : [];
	const positioned = [];
	const rest = [];
	list.forEach((context, index) => {
		const p = layout.positions[String(context?.id ?? "")];
		if (p) positioned.push({ context, index, x: p.x, y: p.y });
		else rest.push(context);
	});
	const band = PLACE_H / 2;
	positioned.sort((a, b) => {
		const rowA = Math.round(a.y / band);
		const rowB = Math.round(b.y / band);
		if (rowA !== rowB) return rowA - rowB;
		if (a.x !== b.x) return a.x - b.x;
		return a.index - b.index;
	});
	return [...positioned.map((entry) => entry.context), ...rest];
}

// ---------------------------------------------------------------- persistence
// Same discipline as restoreWorkspace: exact shape or nothing per entry; a
// wholly unusable payload → null and the caller falls back to createCanvas().

export function serializeCanvas(layout) {
	return { v: 1, positions: layout.positions, view: layout.view };
}

export function restoreCanvas(raw) {
	if (!raw || raw.v !== 1) return null;
	const positions = {};
	if (raw.positions && typeof raw.positions === "object") {
		for (const key of Object.keys(raw.positions)) {
			const p = raw.positions[key];
			if (key && finite(p?.x) && finite(p?.y)) {
				positions[key] = { x: clampCoord(p.x), y: clampCoord(p.y) };
			}
		}
	}
	const v = raw.view;
	const view =
		finite(v?.x) && finite(v?.y) && finite(v?.z)
			? { x: v.x, y: v.y, z: clampZoom(v.z) }
			: { x: 0, y: 0, z: 1 };
	return { v: 1, positions, view };
}
