// app/screen-model.js
// Fractal slice 2 — the pure navigation reducer behind the three screens
// (Board → Island → Session). DOM-free by design: every pane of the slice-7
// multiplexer owns one of these states; the journal feed reconciles them
// against each board snapshot.
//
// Identity discipline: illegal or no-op transitions return the SAME state
// object that came in, so panes can cheap-check `next === prev` and skip a
// re-render. State is ALWAYS one of the three canonical shapes below and never
// carries stray fields — every transition normalizes.
//   { level: "board" }
//   { level: "island",  islandId }
//   { level: "session", islandId, sessionId }

// --- transitions -------------------------------------------------------------

// Descend one level: board + islandId → island, island + sessionId → session.
// Anything else (missing id, over-descending a session) is a no-op by identity.
export function descend(state, target) {
	if (!state || !target) return state;
	if (state.level === "board") {
		const islandId = target.islandId;
		if (!islandId) return state;
		return { level: "island", islandId };
	}
	if (state.level === "island") {
		const sessionId = target.sessionId;
		if (!sessionId) return state;
		return { level: "session", islandId: state.islandId, sessionId };
	}
	return state;
}

// Rise one level toward the board. Identity at the board (nowhere to go).
export function rise(state) {
	if (!state) return state;
	if (state.level === "session") return { level: "island", islandId: state.islandId };
	if (state.level === "island") return { level: "board" };
	return state;
}

// Teleport to any valid, fully-specified state, normalizing away stray fields.
// Malformed targets (unknown level, session without its island, island without
// an id) are rejected by identity.
export function jumpTo(state, target) {
	const normalized = normalize(target);
	return normalized ?? state;
}

// --- reconciliation ----------------------------------------------------------

// Follow the operator's focus across a fresh board snapshot. A session that
// moved to another island is FOLLOWED; a dismissed session falls to its island;
// a razed island falls to the board. An intact focus returns by identity so
// panes don't churn.
export function reconcile(state, board) {
	if (!state || state.level === "board") return state;
	const contexts = contextsOf(board);

	if (state.level === "island") {
		return findContext(contexts, state.islandId) ? state : { level: "board" };
	}

	// level === "session": locate the session by id across all islands.
	const owner = findSessionOwner(contexts, state.sessionId);
	if (owner) {
		// Still where we think it is — identity, no re-render.
		if (owner.id === state.islandId) return state;
		return { level: "session", islandId: owner.id, sessionId: state.sessionId };
	}
	// Session gone: fall to its island if it survives, else the board.
	if (findContext(contexts, state.islandId)) {
		return { level: "island", islandId: state.islandId };
	}
	return { level: "board" };
}

// --- breadcrumbs -------------------------------------------------------------

// Resolve display labels from the snapshot, with the id as its own fallback
// when the state is stale between feed patches (unknown island/session).
export function crumbs(state, board) {
	const trail = [{ level: "board", id: null, label: "Board" }];
	if (!state || state.level === "board") return trail;

	const contexts = contextsOf(board);
	const context = findContext(contexts, state.islandId);
	trail.push({
		level: "island",
		id: state.islandId,
		label: nameOf(context) || state.islandId,
	});
	if (state.level !== "session") return trail;

	const session = findSession(context, state.sessionId);
	trail.push({
		level: "session",
		id: state.sessionId,
		label: nameOf(session) || state.sessionId,
	});
	return trail;
}

// --- hash serialization ------------------------------------------------------

// "" for board, #island:<id>, #session:<islandId>/<sessionId>. Ids are
// percent-encoded so spaces and slashes round-trip.
export function formatScreenHash(state) {
	if (!state || state.level === "board") return "";
	if (state.level === "island") return `#island:${enc(state.islandId)}`;
	if (state.level === "session") {
		return `#session:${enc(state.islandId)}/${enc(state.sessionId)}`;
	}
	return "";
}

// Parse a hash into a valid state, tolerating a missing leading '#'. Anything
// malformed (empty ids, unknown prefix, garbage, null) yields the board — the
// operator is never stranded.
export function parseScreenHash(hash) {
	const board = { level: "board" };
	if (typeof hash !== "string") return board;
	const body = hash.startsWith("#") ? hash.slice(1) : hash;
	if (!body) return board;

	const colon = body.indexOf(":");
	if (colon === -1) return board;
	const kind = body.slice(0, colon);
	const rest = body.slice(colon + 1);

	if (kind === "island") {
		const islandId = dec(rest);
		return islandId ? { level: "island", islandId } : board;
	}
	if (kind === "session") {
		const slash = rest.indexOf("/");
		if (slash === -1) return board;
		const islandId = dec(rest.slice(0, slash));
		const sessionId = dec(rest.slice(slash + 1));
		if (!islandId || !sessionId) return board;
		return { level: "session", islandId, sessionId };
	}
	return board;
}

// --- helpers -----------------------------------------------------------------

// Coerce an arbitrary target into a canonical state, or null if it can't be
// one. This is the single normalizer both jumpTo and (implicitly) the parse
// path lean on to guarantee the three-shape invariant.
function normalize(target) {
	if (!target || typeof target !== "object") return null;
	if (target.level === "board") return { level: "board" };
	if (target.level === "island") {
		return target.islandId ? { level: "island", islandId: target.islandId } : null;
	}
	if (target.level === "session") {
		if (!target.islandId || !target.sessionId) return null;
		return { level: "session", islandId: target.islandId, sessionId: target.sessionId };
	}
	return null;
}

function contextsOf(board) {
	return Array.isArray(board?.contexts) ? board.contexts : [];
}

function findContext(contexts, id) {
	return contexts.find((context) => context?.id === id) ?? null;
}

function findSession(context, id) {
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];
	return sessions.find((session) => session?.id === id) ?? null;
}

// Return the context that currently owns a session id, or null.
function findSessionOwner(contexts, sessionId) {
	for (const context of contexts) {
		if (findSession(context, sessionId)) return context;
	}
	return null;
}

function nameOf(record) {
	return record && typeof record.name === "string" ? record.name : "";
}

function enc(value) {
	return encodeURIComponent(String(value ?? ""));
}

function dec(value) {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}
