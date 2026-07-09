import assert from "node:assert/strict";
import test from "node:test";

import { agentTerminalId, buildSessionPane, shellTerminalId } from "../react-app/src/state/sessionPane.js";

const NOW = Date.parse("2026-07-07T12:00:00.000Z");

function boardFixture() {
	return {
		contexts: [
			{
				id: "build",
				name: "Build",
				sessions: [
					{
						id: "build-1",
						name: "Renderer shell slice",
						branch: "feature/react-tend",
						workspace: "/work/tend/react",
						status: "failed",
						activity: "blocked",
						activityMessage: "Terminal attach failed",
						narrationLine: "Waiting for a terminal",
						lastActivityAt: "2026-07-07T11:52:00.000Z",
						lastError: "rpc process\nis no longer \u0007running",
					},
				],
			},
		],
	};
}

test("React session pane maps board snapshot chrome, notices, and terminal identities", () => {
	const pane = buildSessionPane({
		board: boardFixture(),
		contextId: "build",
		sessionId: "build-1",
		paneId: "pane-7",
		now: NOW,
	});

	assert.equal(pane.id, "build-1");
	assert.equal(pane.title, "Renderer shell slice");
	assert.equal(pane.status, "failed");
	assert.deepEqual(pane.metaParts, ["feature/react-tend", "/work/tend/react", "8m ago", "Build"]);
	assert.equal(pane.activity, "blocked");
	assert.equal(pane.notice, "Waiting for a terminal");
	assert.equal(pane.error, "rpc process is no longer running");
	assert.deepEqual(pane.crumbs.map((crumb) => [crumb.level, crumb.label]), [
		["empty", "Canvas"],
		["context", "Build"],
		["session", "Renderer shell slice"],
	]);
	assert.deepEqual(pane.terminals.agent, {
		key: "agent:pane-7",
		terminalId: "pane:pane-7",
		role: "pi",
		label: "Pi",
		status: "detached",
	});
	assert.deepEqual(pane.terminals.shell, {
		key: "shell:pane-7",
		terminalId: "pane:pane-7:shell",
		role: "shell",
		label: "Shell",
		status: "closed",
	});
	assert.equal(agentTerminalId("pane-7"), "pane:pane-7");
	assert.equal(shellTerminalId("pane-7"), "pane:pane-7:shell");
});

test("React session pane returns null for missing sessions and omits non-failed errors", () => {
	const missing = buildSessionPane({
		board: boardFixture(),
		contextId: "build",
		sessionId: "missing",
		paneId: "pane-7",
		now: NOW,
	});
	assert.equal(missing, null);

	const board = boardFixture();
	board.contexts[0].sessions[0].status = "running";
	const running = buildSessionPane({
		board,
		contextId: "build",
		sessionId: "build-1",
		paneId: "pane-7",
		now: NOW,
	});
	assert.equal(running.error, "");
});
