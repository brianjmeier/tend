// app/screen-model.js
// Fractal slice 2 — the pure navigation reducer behind the three screens
// (Board → Context → Session). DOM-free by design: every pane of the slice-7
// multiplexer owns one of these states; the journal feed reconciles them
// against each board snapshot.
//
// Identity discipline: illegal or no-op transitions return the SAME state
// object that came in, so panes can cheap-check `next === prev` and skip a
// re-render. State is ALWAYS one of the three canonical shapes below and never
// carries stray fields — every transition normalizes.
//   { level: "board" }
//   { level: "context",  contextId }
//   { level: "session", contextId, sessionId }

// --- transitions -------------------------------------------------------------

// Descend one level: board + contextId → context, context + sessionId → session.
// Anything else (missing id, over-descending a session) is a no-op by identity.
export function descend(state, target) {
	if (!state || !target) return state;
	if (state.level === "board") {
		const contextId = target.contextId;
		if (!contextId) return state;
		return { level: "context", contextId };
	}
	if (state.level === "context") {
		const sessionId = target.sessionId;
		if (!sessionId) return state;
		return { level: "session", contextId: state.contextId, sessionId };
	}
	return state;
}

// Rise one level toward the board. Identity at the board (nowhere to go).
export function rise(state) {
	if (!state) return state;
	if (state.level === "session") return { level: "context", contextId: state.contextId };
	if (state.level === "context") return { level: "board" };
	return state;
}

// Teleport to any valid, fully-specified state, normalizing away stray fields.
// Malformed targets (unknown level, session without its context, context without
// an id) are rejected by identity.
export function jumpTo(state, target) {
	const normalized = normalize(target);
	return normalized ?? state;
}

// --- reconciliation ----------------------------------------------------------

// Follow the operator's focus across a fresh board snapshot. A session that
// moved to another context is FOLLOWED; a dismissed session falls to its context;
// a razed context falls to the board. An intact focus returns by identity so
// panes don't churn.
export function reconcile(state, board) {
	if (!state || state.level === "board") return state;
	const contexts = contextsOf(board);

	if (state.level === "context") {
		return findContext(contexts, state.contextId) ? state : { level: "board" };
	}

	// level === "session": locate the session by id across all contexts.
	const owner = findSessionOwner(contexts, state.sessionId);
	if (owner) {
		// Still where we think it is — identity, no re-render.
		if (owner.id === state.contextId) return state;
		return { level: "session", contextId: owner.id, sessionId: state.sessionId };
	}
	// Session gone: fall to its context if it survives, else the board.
	if (findContext(contexts, state.contextId)) {
		return { level: "context", contextId: state.contextId };
	}
	return { level: "board" };
}

// --- breadcrumbs -------------------------------------------------------------

// Resolve display labels from the snapshot, with the id as its own fallback
// when the state is stale between feed patches (unknown context/session).
export function crumbs(state, board) {
	const trail = [{ level: "board", id: null, label: "Board" }];
	if (!state || state.level === "board") return trail;

	const contexts = contextsOf(board);
	const context = findContext(contexts, state.contextId);
	trail.push({
		level: "context",
		id: state.contextId,
		label: nameOf(context) || state.contextId,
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

// "" for board, #context:<id>, #session:<contextId>/<sessionId>. Ids are
// percent-encoded so spaces and slashes round-trip.
export function formatScreenHash(state) {
	if (!state || state.level === "board") return "";
	if (state.level === "context") return `#context:${enc(state.contextId)}`;
	if (state.level === "session") {
		return `#session:${enc(state.contextId)}/${enc(state.sessionId)}`;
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

	// "island" is the pre-rename hash vocabulary — old deep links keep working.
	if (kind === "context" || kind === "island") {
		const contextId = dec(rest);
		return contextId ? { level: "context", contextId } : board;
	}
	if (kind === "session") {
		const slash = rest.indexOf("/");
		if (slash === -1) return board;
		const contextId = dec(rest.slice(0, slash));
		const sessionId = dec(rest.slice(slash + 1));
		if (!contextId || !sessionId) return board;
		return { level: "session", contextId, sessionId };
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
	if (target.level === "context") {
		return target.contextId ? { level: "context", contextId: target.contextId } : null;
	}
	if (target.level === "session") {
		if (!target.contextId || !target.sessionId) return null;
		return { level: "session", contextId: target.contextId, sessionId: target.sessionId };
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
