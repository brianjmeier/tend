import assert from "node:assert/strict";
import test from "node:test";
import {
	descend,
	rise,
	jumpTo,
	reconcile,
	crumbs,
	parseScreenHash,
	formatScreenHash,
} from "../packages/core/src/screen-model.js";

// The pure navigation reducer behind the screens. DOM-free by design: every
// pane of the multiplexer owns one of these states, and the journal feed
// reconciles them against each board snapshot. Illegal or no-op transitions
// return the SAME state object (identity), so callers can cheap-check
// `next === prev`. Ticket 025: {level:"board"} retired — the root / fallback
// subject is {level:"empty"} (the composer tile).

const board = () => ({
	contexts: [
		{
			id: "babysitters",
			name: "PR Babysitters",
			sessions: [
				{ id: "s-2500", name: "Resolve PR #2500 conflicts", status: "running" },
				{ id: "s-2501", name: "Resolve PR #2501 conflicts", status: "waiting" },
			],
		},
		{
			id: "reviewers",
			name: "PR Reviewers",
			sessions: [{ id: "s-9000", name: "Review queue sweep", status: "running" }],
		},
	],
});

const EMPTY_STATE = { level: "empty" };

test("descend walks one level at a time and rejects illegal targets by identity", () => {
	const context = descend(EMPTY_STATE, { contextId: "babysitters" });
	assert.deepEqual(context, { level: "context", contextId: "babysitters" });

	const session = descend(context, { sessionId: "s-2500" });
	assert.deepEqual(session, {
		level: "session",
		contextId: "babysitters",
		sessionId: "s-2500",
	});

	// Missing ids, over-descending, or malformed targets: same object back.
	assert.equal(descend(EMPTY_STATE, {}), EMPTY_STATE);
	assert.equal(descend(EMPTY_STATE, { sessionId: "s-2500" }), EMPTY_STATE);
	assert.equal(descend(context, {}), context);
	assert.equal(descend(session, { sessionId: "s-2501" }), session);
	assert.equal(descend(session, undefined), session);
});

test("rise walks back up and is identity at the empty root", () => {
	const session = { level: "session", contextId: "babysitters", sessionId: "s-2500" };
	const context = rise(session);
	assert.deepEqual(context, { level: "context", contextId: "babysitters" });
	assert.deepEqual(rise(context), { level: "empty" });
	assert.equal(rise(EMPTY_STATE), EMPTY_STATE);
});

test("jumpTo teleports to any valid state and rejects malformed ones by identity", () => {
	const start = EMPTY_STATE;
	assert.deepEqual(jumpTo(start, { level: "session", contextId: "reviewers", sessionId: "s-9000" }), {
		level: "session",
		contextId: "reviewers",
		sessionId: "s-9000",
	});
	assert.deepEqual(jumpTo(start, { level: "context", contextId: "reviewers" }), {
		level: "context",
		contextId: "reviewers",
	});
	// The retired board level coerces to the empty root (compat).
	assert.deepEqual(
		jumpTo({ level: "context", contextId: "reviewers" }, { level: "board" }),
		{ level: "empty" },
	);
	assert.deepEqual(
		jumpTo({ level: "context", contextId: "reviewers" }, { level: "empty" }),
		{ level: "empty" },
	);
	// Malformed: unknown level, session without its context, context without id.
	assert.equal(jumpTo(start, { level: "orbit", contextId: "x" }), start);
	assert.equal(jumpTo(start, { level: "session", sessionId: "s-9000" }), start);
	assert.equal(jumpTo(start, { level: "context" }), start);
	assert.equal(jumpTo(start, undefined), start);
	// jumpTo normalizes: stray fields from the target do not leak into state.
	const jumped = jumpTo(start, { level: "context", contextId: "reviewers", junk: true });
	assert.deepEqual(Object.keys(jumped).sort(), ["contextId", "level"]);
});

test("reconcile follows a moved session and falls back to the nearest ancestor", () => {
	const session = { level: "session", contextId: "babysitters", sessionId: "s-2500" };

	// Intact board: identity (no re-render churn).
	assert.equal(reconcile(session, board()), session);
	assert.equal(reconcile(EMPTY_STATE, board()), EMPTY_STATE);

	// Session moved to another context: the state FOLLOWS it.
	const moved = board();
	const [s2500] = moved.contexts[0].sessions.splice(0, 1);
	moved.contexts[1].sessions.push(s2500);
	assert.deepEqual(reconcile(session, moved), {
		level: "session",
		contextId: "reviewers",
		sessionId: "s-2500",
	});

	// Session dismissed: fall to its context (which still exists).
	const dismissed = board();
	dismissed.contexts[0].sessions = dismissed.contexts[0].sessions.filter((s) => s.id !== "s-2500");
	assert.deepEqual(reconcile(session, dismissed), { level: "context", contextId: "babysitters" });

	// Session AND context gone: fall to the empty root.
	const razed = board();
	razed.contexts = razed.contexts.filter((c) => c.id !== "babysitters");
	assert.deepEqual(reconcile(session, razed), { level: "empty" });

	// Context view of a removed context: fall to the empty root; intact: identity.
	const contextState = { level: "context", contextId: "babysitters" };
	assert.equal(reconcile(contextState, board()), contextState);
	assert.deepEqual(reconcile(contextState, razed), { level: "empty" });

	// A degenerate snapshot (no contexts) never strands the operator.
	assert.deepEqual(reconcile(session, {}), { level: "empty" });
});

test("crumbs resolve labels from the snapshot with id fallbacks", () => {
	// The root crumb keeps its "Canvas" label but rides the empty level now.
	assert.deepEqual(crumbs(EMPTY_STATE, board()), [{ level: "empty", id: null, label: "Canvas" }]);

	assert.deepEqual(crumbs({ level: "context", contextId: "babysitters" }, board()), [
		{ level: "empty", id: null, label: "Canvas" },
		{ level: "context", id: "babysitters", label: "PR Babysitters" },
	]);

	assert.deepEqual(
		crumbs({ level: "session", contextId: "babysitters", sessionId: "s-2500" }, board()),
		[
			{ level: "empty", id: null, label: "Canvas" },
			{ level: "context", id: "babysitters", label: "PR Babysitters" },
			{ level: "session", id: "s-2500", label: "Resolve PR #2500 conflicts" },
		],
	);

	// Unknown ids (stale state between feed patches): the id IS the label.
	assert.deepEqual(crumbs({ level: "session", contextId: "ghost", sessionId: "s-x" }, board()), [
		{ level: "empty", id: null, label: "Canvas" },
		{ level: "context", id: "ghost", label: "ghost" },
		{ level: "session", id: "s-x", label: "s-x" },
	]);
});

test("screen hash round-trips and never parses into a stranded state", () => {
	// The empty/composer root writes no hash (like the retired board did).
	assert.equal(formatScreenHash(EMPTY_STATE), "");
	assert.equal(formatScreenHash({ level: "board" }), "");
	assert.equal(formatScreenHash({ level: "context", contextId: "babysitters" }), "#context:babysitters");
	assert.equal(
		formatScreenHash({ level: "session", contextId: "babysitters", sessionId: "s-2500" }),
		"#session:babysitters/s-2500",
	);

	for (const state of [
		EMPTY_STATE,
		{ level: "context", contextId: "babysitters" },
		{ level: "session", contextId: "babysitters", sessionId: "s-2500" },
		// Ids with URL-hostile characters survive the round trip.
		{ level: "session", contextId: "my context", sessionId: "s/1" },
	]) {
		assert.deepEqual(parseScreenHash(formatScreenHash(state)), state);
	}

	// Tolerates a missing leading '#'.
	assert.deepEqual(parseScreenHash("context:babysitters"), {
		level: "context",
		contextId: "babysitters",
	});

	// Garbage, empty ids, unknown prefixes, board-ish: the empty root, never a
	// broken state.
	for (const hash of ["", "#", "#context:", "#session:only-context", "#warp:x", "#session:/s-1", "#board", null]) {
		assert.deepEqual(parseScreenHash(hash), { level: "empty" });
	}

	// Pre-rename deep links ("#island:<id>") keep working — parsed into the
	// canonical context state (and re-serialized as #context: from then on).
	assert.deepEqual(parseScreenHash("#island:babysitters"), {
		level: "context",
		contextId: "babysitters",
	});
	assert.deepEqual(parseScreenHash("#island:"), { level: "empty" });
});
