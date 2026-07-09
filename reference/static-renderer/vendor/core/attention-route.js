// app/attention-route.js
// Fractal slice 8 — the attention router behind `n` / the need-you chip.
// Pure and DOM-free.
//
// Ordering (design rule 5): fold the waiting items by cause biggest-first
// (groupWaitingByCause fold order), oldest first inside a fold. Subjects
// already VISIBLE in any pane are skipped, as is the current subject. The
// order wraps: from the current subject we advance to the item AFTER it.
// null when nothing is left to land on.

import { groupWaitingByCause } from "./rail-groups.js";

// Oldest-first inside a fold: sort by `at` ascending, missing `at` last.
function oldestFirst(a, b) {
	const av = String(a?.at ?? "");
	const bv = String(b?.at ?? "");
	if (!av && !bv) return 0;
	if (!av) return 1;
	if (!bv) return -1;
	return av.localeCompare(bv);
}

// The full firing order: biggest fold first, oldest first inside each fold.
// Only items that carry a sessionId are addressable.
function firingOrder(attention) {
	const waiting = Array.isArray(attention?.waiting) ? attention.waiting : [];
	const order = [];
	for (const fold of groupWaitingByCause(waiting)) {
		for (const item of [...fold.items].sort(oldestFirst)) {
			if (item?.sessionId) order.push(item);
		}
	}
	return order;
}

// The set of sessionIds already on screen in any pane.
function visibleSessionIds(panes) {
	const ids = new Set();
	for (const pane of Array.isArray(panes) ? panes : []) {
		const sid = pane?.screenState?.sessionId;
		if (sid) ids.add(String(sid));
	}
	return ids;
}

/**
 * The next waiting subject to land on for the focused pane.
 * @returns the full waiting item (has sessionId + contextId), or null.
 */
export function nextFire({ attention, panes, current } = {}) {
	const order = firingOrder(attention);
	if (order.length === 0) return null;

	const visible = visibleSessionIds(panes);
	const currentId = current?.sessionId ? String(current.sessionId) : "";

	// Start after the current subject in the order (wrap); otherwise from head.
	const currentIdx = currentId ? order.findIndex((item) => String(item.sessionId) === currentId) : -1;
	const start = currentIdx === -1 ? 0 : currentIdx + 1;

	for (let step = 0; step < order.length; step += 1) {
		const item = order[(start + step) % order.length];
		const sid = String(item.sessionId);
		if (sid === currentId) continue;
		if (visible.has(sid)) continue;
		return item;
	}
	return null;
}

/**
 * The previous waiting subject — the same router walked in reverse. `p` in the
 * keyboard map. Honest mirror of nextFire: same fold/age order, same skips.
 */
export function prevFire({ attention, panes, current } = {}) {
	const order = firingOrder(attention);
	if (order.length === 0) return null;

	const visible = visibleSessionIds(panes);
	const currentId = current?.sessionId ? String(current.sessionId) : "";

	const currentIdx = currentId ? order.findIndex((item) => String(item.sessionId) === currentId) : -1;
	// From the current subject, step BACKWARD (wrap); otherwise from the tail.
	const start = currentIdx === -1 ? order.length - 1 : currentIdx - 1 + order.length;

	for (let step = 0; step < order.length; step += 1) {
		const item = order[(start - step + order.length * 2) % order.length];
		const sid = String(item.sessionId);
		if (sid === currentId) continue;
		if (visible.has(sid)) continue;
		return item;
	}
	return null;
}
