import assert from "node:assert/strict";
import test from "node:test";

import { buildBoardOverview } from "../react-app/src/state/boardOverview.js";
import { sampleBoard } from "../react-app/src/data/boardSeed.ts";

const NOW = Date.parse("2026-07-09T12:00:00.000Z");
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();

function fixture() {
	return {
		contexts: [
			{
				id: "build",
				name: "Build",
				sessions: [
					{
						id: "blocked",
						name: "Renderer shell",
						status: "running",
						activity: "blocked",
						activityMessage: "Terminal attach failed",
						lastActivityAt: ago(8),
					},
					{
						id: "working",
						name: "Wire board headline",
						status: "running",
						activity: "turn",
						lastActivityAt: ago(2),
					},
				],
				monitors: [{ id: "build-monitor", name: "Build monitor", scheduler: { status: "stopped" } }],
			},
		],
	};
}

test("React board overview projects attention into the Fractal headline and context rollups", () => {
	const overview = buildBoardOverview({ board: fixture(), records: [], now: NOW });

	assert.deepEqual(overview.headline, {
		clear: false,
		total: 1,
		causeText: "1 agents blocked",
		sessionCount: 2,
		monitorsUp: 0,
		monitorsAll: 1,
		automationPaused: true,
	});
	assert.equal(overview.contexts.length, 1);
	assert.equal(overview.contexts[0].id, "build");
	assert.deepEqual(overview.contexts[0].chips, {
		failed: 0,
		waiting: 0,
		working: 1,
		paused: true,
	});
	assert.equal(overview.contexts[0].causeRows[0].label, "Agents blocked");
	assert.deepEqual(overview.contexts[0].rows.map((row) => [row.id, row.state]), [["working", "working"]]);
});

test("React board overview gives a truthful empty state", () => {
	const overview = buildBoardOverview({ board: { contexts: [] }, records: [], now: NOW });

	assert.equal(overview.headline.clear, true);
	assert.equal(overview.headline.sessionCount, 0);
	assert.deepEqual(overview.contexts, []);
	assert.equal(overview.emptyText, "No contexts yet. Create a context to define your first workflow.");
});

test("demo board attention agrees with its visibly blocked Review context", () => {
	const overview = buildBoardOverview({ board: sampleBoard(), records: [], now: Date.now() });

	assert.equal(overview.headline.clear, false);
	assert.equal(overview.headline.total, 1);
	assert.match(overview.headline.causeText, /agents blocked/);
	assert.equal(overview.contexts.find((context) => context.id === "review")?.causeRows[0]?.cause, "agent-blocked");
});
