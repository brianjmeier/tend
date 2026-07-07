import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
	DEFAULT_TERMINAL_COLS,
	DEFAULT_TERMINAL_ROWS,
	buildTerminalAttachRequest,
	buildTerminalCloseRequest,
	buildTerminalResizeRequest,
	buildTerminalWriteRequest,
	interpretTerminalEvent,
	normalizeDimension,
	routeTerminalEvent,
} from "../packages/core/src/terminal-bridge.js";

const repoFile = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");
const terminal = { sessionId: "work-1", terminalId: "pi" };

test("normalizeDimension keeps positive integers and falls back otherwise", () => {
	assert.equal(normalizeDimension(120, 80), 120);
	assert.equal(normalizeDimension("100", 80), 100);
	assert.equal(normalizeDimension(40.9, 80), 40);
	assert.equal(normalizeDimension(0, 80), 80);
	assert.equal(normalizeDimension(-5, 80), 80);
	assert.equal(normalizeDimension(Number.NaN, 80), 80);
	assert.equal(normalizeDimension(undefined, 80), 80);
});

test("buildTerminalWriteRequest forwards raw keystrokes as a string", () => {
	assert.deepEqual(buildTerminalWriteRequest(terminal, "ls\r"), {
		sessionId: "work-1",
		terminalId: "pi",
		data: "ls\r",
	});
	assert.equal(buildTerminalWriteRequest(terminal, undefined).data, "");
});

test("buildTerminalResizeRequest normalizes the proposed dimensions", () => {
	assert.deepEqual(buildTerminalResizeRequest(terminal, { cols: 132, rows: 40 }), {
		sessionId: "work-1",
		terminalId: "pi",
		cols: 132,
		rows: 40,
	});
	assert.deepEqual(buildTerminalResizeRequest(terminal, {}), {
		sessionId: "work-1",
		terminalId: "pi",
		cols: DEFAULT_TERMINAL_COLS,
		rows: DEFAULT_TERMINAL_ROWS,
	});
});

test("buildTerminalCloseRequest targets the session + terminal", () => {
	assert.deepEqual(buildTerminalCloseRequest(terminal), { sessionId: "work-1", terminalId: "pi" });
});

test("interpretTerminalEvent routes PTY output, lifecycle, and errors", () => {
	assert.deepEqual(
		interpretTerminalEvent({ sessionId: "work-1", terminalId: "pi", event: { type: "output", data: "hi" } }, terminal),
		{ kind: "output", data: "hi" },
	);
	assert.deepEqual(
		interpretTerminalEvent({ sessionId: "work-1", terminalId: "pi", event: { type: "exited" } }, terminal),
		{ kind: "status", status: "exited" },
	);
	assert.deepEqual(
		interpretTerminalEvent({ sessionId: "work-1", terminalId: "pi", event: { type: "error" } }, terminal),
		{ kind: "error", message: "terminal error" },
	);
});

test("interpretTerminalEvent ignores events for other sessions or terminals", () => {
	const output = { event: { type: "output", data: "x" } };
	assert.equal(interpretTerminalEvent({ sessionId: "work-1", terminalId: "pi", ...output }, undefined).kind, "ignore");
	assert.equal(interpretTerminalEvent({ sessionId: "other", terminalId: "pi", ...output }, terminal).kind, "ignore");
	assert.equal(interpretTerminalEvent({ sessionId: "work-1", terminalId: "zsh", ...output }, terminal).kind, "ignore");
	assert.equal(
		interpretTerminalEvent({ sessionId: "work-1", terminalId: "pi", event: { type: "weird" } }, terminal).kind,
		"ignore",
	);
});

test("buildTerminalAttachRequest keeps the pi agent request historical (no role/terminalId)", () => {
	assert.deepEqual(buildTerminalAttachRequest({ id: "work-1" }, { cols: 120, rows: 40, role: "pi" }), {
		sessionId: "work-1",
		cols: 120,
		rows: 40,
		restartIfNotRunning: true,
	});
	// Defaults + omitted role behave like the prior single-terminal attach.
	assert.deepEqual(buildTerminalAttachRequest({ id: "work-1" }), {
		sessionId: "work-1",
		cols: DEFAULT_TERMINAL_COLS,
		rows: DEFAULT_TERMINAL_ROWS,
		restartIfNotRunning: true,
	});
});

test("buildTerminalAttachRequest stamps role + terminalId for the side shell", () => {
	assert.deepEqual(
		buildTerminalAttachRequest({ id: "work-1" }, { cols: 90, rows: 30, role: "shell", terminalId: "shell" }),
		{ sessionId: "work-1", cols: 90, rows: 30, restartIfNotRunning: true, role: "shell", terminalId: "shell" },
	);
});

test("routeTerminalEvent dispatches output to the owning terminal by terminalId", () => {
	const registry = new Map([
		["pi", { terminal: { sessionId: "work-1", terminalId: "term-1" } }],
		["shell", { terminal: { sessionId: "work-1", terminalId: "shell" } }],
	]);
	const agentOut = routeTerminalEvent(
		{ sessionId: "work-1", terminalId: "term-1", event: { type: "output", data: "agent" } },
		registry,
	);
	assert.deepEqual(agentOut, { terminalId: "pi", action: { kind: "output", data: "agent" } });

	const shellOut = routeTerminalEvent(
		{ sessionId: "work-1", terminalId: "shell", event: { type: "output", data: "shell" } },
		registry,
	);
	assert.deepEqual(shellOut, { terminalId: "shell", action: { kind: "output", data: "shell" } });
});

test("routeTerminalEvent ignores events no registered terminal owns", () => {
	const registry = new Map([["pi", { terminal: { sessionId: "work-1", terminalId: "term-1" } }]]);
	assert.deepEqual(
		routeTerminalEvent({ sessionId: "work-1", terminalId: "shell", event: { type: "output", data: "x" } }, registry),
		{ action: { kind: "ignore" } },
	);
	assert.deepEqual(
		routeTerminalEvent({ sessionId: "other", terminalId: "term-1", event: { type: "output", data: "x" } }, registry),
		{ action: { kind: "ignore" } },
	);
	assert.deepEqual(routeTerminalEvent(undefined, registry), { action: { kind: "ignore" } });
});

test("the renderer reuses Pi's terminal and drops the custom chat input", () => {
	const html = repoFile("app/index.html");
	assert.match(html, /vendor\/xterm\.css/);
	assert.match(html, /vendor\/xterm\.js/);
	assert.match(html, /vendor\/addon-fit\.js/);
	// Ticket 025: terminal mounts are per-PANE (class .agent-mount in the session
	// template), not a singleton #terminal-output. The custom chat input stays gone.
	// Ticket 026: the session tile migrated to Tailwind utilities — the mount keeps the
	// `.terminal-pane`/`.agent-mount` hook classes (xterm mount identity) inside a utility
	// class="" string, and the notice/state hooks moved to `data-ss="…"`.
	assert.match(html, /class="terminal-pane agent-mount[^"]*"/);
	assert.match(html, /data-ss="notice"/);
	assert.doesNotMatch(html, /id="terminal-output"/);
	assert.doesNotMatch(html, /id="terminal-form"/);
	assert.doesNotMatch(html, /id="terminal-input"/);

	const main = repoFile("app/main.js");
	assert.match(main, /from "\.\/vendor\/core\/terminal-bridge\.js"/);
	assert.match(main, /window\.Terminal/);
	assert.match(main, /\.onData\(/);
	assert.match(main, /tend_session_terminal_resize/);
	assert.doesNotMatch(main, /function sendTerminalInput/);
	assert.doesNotMatch(main, /appendTerminalOutput/);
});

test("the session tile exposes a per-tile side shell terminal (concurrent, mount + toggle + shell role)", () => {
	const html = repoFile("app/index.html");
	// Per-tile shell mount + toggle live inside the session template. Ticket 026: the shell
	// mount keeps its `.terminal-pane`/`.shell-mount` hook classes inside a utility class="";
	// the toggle + terminals region moved to `data-ss="…"` logic hooks.
	assert.match(html, /class="terminal-pane shell-mount[^"]*"/);
	assert.match(html, /data-ss="toggle-shell"/);
	assert.match(html, /data-ss="terminals"/);
	assert.doesNotMatch(html, /id="shell-terminal-output"/);

	const main = repoFile("app/main.js");
	// Concurrent terminals: each tile's agent + shell attach with a distinct backend
	// terminalId derived from the pane id, and output is routed by terminalId.
	assert.match(main, /role: SHELL_ROLE/);
	assert.match(main, /terminalId: shellTerminalId\(paneId\)/);
	assert.match(main, /function shellTerminalId\(paneId\)/);
	assert.match(main, /`pane:\$\{paneId\}`/);
	assert.match(main, /routeTerminalEvent/);
});
