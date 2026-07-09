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

test("the React renderer wires terminal wells to the Tend terminal command surface", () => {
	const app = repoFile("react-app/src/App.tsx");
	const input = repoFile("react-app/src/components/ui/input.tsx");
	const css = repoFile("react-app/src/styles.css");
	const lifecycle = repoFile("react-app/src/state/usePaneTerminalLifecycle.ts");
	const types = repoFile("react-app/src/types/tend-core.d.ts");

	assert.match(app, /function TerminalWell/);
	assert.match(app, /<TerminalWell[\s\S]*onInput=\{\(data\) => terminal\.sendTerminalInput\("agent", data\)\}[\s\S]*terminal=\{terminal\.terminals\.agent\}/);
	assert.match(app, /className="terminal-pane"/);
	assert.match(app, /className="terminal-output"/);
	assert.match(app, /className="terminal-input-form"/);
	assert.match(app, /onSubmit=\{handleSubmit\}/);
	assert.match(app, /import \{ Input \} from "@\/components\/ui\/input";/);
	assert.match(app, /import \{ Button \} from "@\/components\/ui\/button";/);
	assert.match(input, /forwardRef<HTMLInputElement/);
	assert.match(app, /<Input[\s\S]*className="terminal-input"[\s\S]*value=\{draft\}/);
	assert.match(app, /<Button[\s\S]*className="terminal-send-button"[\s\S]*type="submit"[\s\S]*variant="plain"/);
	const terminalWell = app.match(/function TerminalWell[\s\S]*?function ContextOverview/)?.[0] ?? "";
	assert.doesNotMatch(terminalWell, /<input[\s\S]*className="terminal-input"/);
	assert.doesNotMatch(terminalWell, /<button[\s\S]*className="terminal-send-button"/);
	assert.match(css, /\.terminal-pane/);
	assert.match(css, /\.terminal-output/);
	assert.match(css, /\.terminal-input-form/);
	assert.match(
		css,
		/\.session-toast-viewport\s*\{[\s\S]*pointer-events:\s*none;/,
		"session toast viewport must not intercept terminal clicks",
	);
	assert.match(
		css,
		/\.session-notice-toast\s*\{[\s\S]*pointer-events:\s*auto;/,
		"session toast body remains interactive for Radix dismiss controls",
	);
	assert.match(lifecycle, /buildTerminalAttachRequest/);
	assert.match(lifecycle, /buildTerminalWriteRequest/);
	assert.match(lifecycle, /buildTerminalResizeRequest/);
	assert.match(lifecycle, /buildTerminalCloseRequest/);
	assert.match(lifecycle, /TERMINAL_OUTPUT_EVENT/);
	assert.match(lifecycle, /serveEventStreamUrl/);
	assert.match(lifecycle, /parseServeEventData/);
	assert.match(lifecycle, /sendTerminalInput/);
	for (const command of [
		"tend_session_terminal_attach",
		"tend_session_terminal_write",
		"tend_session_terminal_resize",
		"tend_session_terminal_close",
	]) {
		assert.match(lifecycle, new RegExp(command));
	}
	assert.match(types, /module "\.\.\/\.\.\/\.\.\/packages\/core\/src\/terminal-bridge\.js"/);
	assert.match(types, /module "\.\.\/\.\.\/\.\.\/packages\/core\/src\/transport-invoke\.js"/);
});

test("the React session tile exposes a per-tile side shell terminal", () => {
	const app = repoFile("react-app/src/App.tsx");
	const sessionPane = repoFile("react-app/src/state/sessionPane.js");
	const lifecycle = repoFile("react-app/src/state/usePaneTerminalLifecycle.ts");

	assert.match(app, /<Collapsible open=\{terminal\.shellOpen\} onOpenChange=\{terminal\.setShellOpen\} asChild>/);
	assert.match(app, /<CollapsibleTrigger asChild>\s*<ToolbarButton[\s\S]*aria-label=\{terminal\.shellOpen \? "Close session shell" : "Open session shell"\}[\s\S]*aria-expanded=\{terminal\.shellOpen\}/);
	assert.doesNotMatch(app, /terminal\.toggleShell/);
	assert.doesNotMatch(app, /<CollapsibleTrigger asChild>\s*<Toggle|pressed=\{terminal\.shellOpen\}/);
	assert.match(app, /<CollapsibleContent className="session-shell-panel">[\s\S]*<TerminalWell[\s\S]*onInput=\{\(data\) => terminal\.sendTerminalInput\("shell", data\)\}[\s\S]*terminal=\{terminal\.terminals\.shell\}/);
	assert.doesNotMatch(app, /terminal\.shellOpen \? \([\s\S]*<TerminalWell terminal=\{terminal\.terminals\.shell\}/);
	assert.match(app, /data-shell-open=\{terminal\.shellOpen \? "true" : "false"\}/);
	assert.doesNotMatch(app, /id="shell-terminal-output"/);
	assert.match(sessionPane, /const AGENT_ROLE = "pi"/);
	assert.match(sessionPane, /const SHELL_ROLE = "shell"/);
	assert.match(sessionPane, /role: AGENT_ROLE/);
	assert.match(sessionPane, /role: SHELL_ROLE/);
	assert.match(sessionPane, /terminalId: agentTerminalId\(paneId\)/);
	assert.match(sessionPane, /terminalId: shellTerminalId\(paneId\)/);
	assert.match(sessionPane, /export function agentTerminalId\(paneId\)/);
	assert.match(sessionPane, /export function shellTerminalId\(paneId\)/);
	assert.match(sessionPane, /`pane:\$\{String\(paneId \?\? ""\)\}`/);
	assert.match(sessionPane, /`pane:\$\{String\(paneId \?\? ""\)\}:shell`/);
	assert.doesNotMatch(lifecycle, /toggleShell/);
});
