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

// Fractal slice 2 — the pure navigation reducer behind the three screens
// (Board → Island → Session). DOM-free by design: every pane of the slice-7
// multiplexer owns one of these states, and the journal feed reconciles them
// against each board snapshot. Illegal or no-op transitions return the SAME
// state object (identity), so callers can cheap-check `next === prev`.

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

const BOARD_STATE = { level: "board" };

test("descend walks one level at a time and rejects illegal targets by identity", () => {
	const island = descend(BOARD_STATE, { islandId: "babysitters" });
	assert.deepEqual(island, { level: "island", islandId: "babysitters" });

	const session = descend(island, { sessionId: "s-2500" });
	assert.deepEqual(session, {
		level: "session",
		islandId: "babysitters",
		sessionId: "s-2500",
	});

	// Missing ids, over-descending, or malformed targets: same object back.
	assert.equal(descend(BOARD_STATE, {}), BOARD_STATE);
	assert.equal(descend(BOARD_STATE, { sessionId: "s-2500" }), BOARD_STATE);
	assert.equal(descend(island, {}), island);
	assert.equal(descend(session, { sessionId: "s-2501" }), session);
	assert.equal(descend(session, undefined), session);
});

test("rise walks back up and is identity at the board", () => {
	const session = { level: "session", islandId: "babysitters", sessionId: "s-2500" };
	const island = rise(session);
	assert.deepEqual(island, { level: "island", islandId: "babysitters" });
	assert.deepEqual(rise(island), { level: "board" });
	assert.equal(rise(BOARD_STATE), BOARD_STATE);
});

test("jumpTo teleports to any valid state and rejects malformed ones by identity", () => {
	const start = BOARD_STATE;
	assert.deepEqual(jumpTo(start, { level: "session", islandId: "reviewers", sessionId: "s-9000" }), {
		level: "session",
		islandId: "reviewers",
		sessionId: "s-9000",
	});
	assert.deepEqual(jumpTo(start, { level: "island", islandId: "reviewers" }), {
		level: "island",
		islandId: "reviewers",
	});
	assert.deepEqual(
		jumpTo({ level: "island", islandId: "reviewers" }, { level: "board" }),
		{ level: "board" },
	);
	// Malformed: unknown level, session without its island, island without id.
	assert.equal(jumpTo(start, { level: "orbit", islandId: "x" }), start);
	assert.equal(jumpTo(start, { level: "session", sessionId: "s-9000" }), start);
	assert.equal(jumpTo(start, { level: "island" }), start);
	assert.equal(jumpTo(start, undefined), start);
	// jumpTo normalizes: stray fields from the target do not leak into state.
	const jumped = jumpTo(start, { level: "island", islandId: "reviewers", junk: true });
	assert.deepEqual(Object.keys(jumped).sort(), ["islandId", "level"]);
});

test("reconcile follows a moved session and falls back to the nearest ancestor", () => {
	const session = { level: "session", islandId: "babysitters", sessionId: "s-2500" };

	// Intact board: identity (no re-render churn).
	assert.equal(reconcile(session, board()), session);
	assert.equal(reconcile(BOARD_STATE, board()), BOARD_STATE);

	// Session moved to another island: the state FOLLOWS it.
	const moved = board();
	const [s2500] = moved.contexts[0].sessions.splice(0, 1);
	moved.contexts[1].sessions.push(s2500);
	assert.deepEqual(reconcile(session, moved), {
		level: "session",
		islandId: "reviewers",
		sessionId: "s-2500",
	});

	// Session dismissed: fall to its island (which still exists).
	const dismissed = board();
	dismissed.contexts[0].sessions = dismissed.contexts[0].sessions.filter((s) => s.id !== "s-2500");
	assert.deepEqual(reconcile(session, dismissed), { level: "island", islandId: "babysitters" });

	// Session AND island gone: fall to the board.
	const razed = board();
	razed.contexts = razed.contexts.filter((c) => c.id !== "babysitters");
	assert.deepEqual(reconcile(session, razed), { level: "board" });

	// Island view of a removed island: fall to the board; intact: identity.
	const islandState = { level: "island", islandId: "babysitters" };
	assert.equal(reconcile(islandState, board()), islandState);
	assert.deepEqual(reconcile(islandState, razed), { level: "board" });

	// A degenerate snapshot (no contexts) never strands the operator.
	assert.deepEqual(reconcile(session, {}), { level: "board" });
});

test("crumbs resolve labels from the snapshot with id fallbacks", () => {
	assert.deepEqual(crumbs(BOARD_STATE, board()), [{ level: "board", id: null, label: "Board" }]);

	assert.deepEqual(crumbs({ level: "island", islandId: "babysitters" }, board()), [
		{ level: "board", id: null, label: "Board" },
		{ level: "island", id: "babysitters", label: "PR Babysitters" },
	]);

	assert.deepEqual(
		crumbs({ level: "session", islandId: "babysitters", sessionId: "s-2500" }, board()),
		[
			{ level: "board", id: null, label: "Board" },
			{ level: "island", id: "babysitters", label: "PR Babysitters" },
			{ level: "session", id: "s-2500", label: "Resolve PR #2500 conflicts" },
		],
	);

	// Unknown ids (stale state between feed patches): the id IS the label.
	assert.deepEqual(crumbs({ level: "session", islandId: "ghost", sessionId: "s-x" }, board()), [
		{ level: "board", id: null, label: "Board" },
		{ level: "island", id: "ghost", label: "ghost" },
		{ level: "session", id: "s-x", label: "s-x" },
	]);
});

test("screen hash round-trips and never parses into a stranded state", () => {
	assert.equal(formatScreenHash(BOARD_STATE), "");
	assert.equal(formatScreenHash({ level: "island", islandId: "babysitters" }), "#island:babysitters");
	assert.equal(
		formatScreenHash({ level: "session", islandId: "babysitters", sessionId: "s-2500" }),
		"#session:babysitters/s-2500",
	);

	for (const state of [
		BOARD_STATE,
		{ level: "island", islandId: "babysitters" },
		{ level: "session", islandId: "babysitters", sessionId: "s-2500" },
		// Ids with URL-hostile characters survive the round trip.
		{ level: "session", islandId: "my island", sessionId: "s/1" },
	]) {
		assert.deepEqual(parseScreenHash(formatScreenHash(state)), state);
	}

	// Tolerates a missing leading '#'.
	assert.deepEqual(parseScreenHash("island:babysitters"), {
		level: "island",
		islandId: "babysitters",
	});

	// Garbage, empty ids, unknown prefixes: the board, never a broken state.
	for (const hash of ["", "#", "#island:", "#session:only-island", "#warp:x", "#session:/s-1", null]) {
		assert.deepEqual(parseScreenHash(hash), { level: "board" });
	}
});
