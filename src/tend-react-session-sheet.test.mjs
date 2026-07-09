import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	buildTerminalAttachRequest,
	buildTerminalCloseRequest,
	buildTerminalWriteRequest,
	routeTerminalEvent,
} from "../packages/core/src/terminal-bridge.js";
import { agentTerminalId, buildSessionPane, shellTerminalId } from "../react-app/src/state/sessionPane.js";

const read = (path) => readFileSync(path, "utf8");

function sessionPaneSource() {
	const app = read("react-app/src/App.tsx");
	const source = app.match(/function SessionPane[\s\S]*?type ReviewSurfaceView/)?.[0] ?? "";
	assert.ok(source, "SessionPane source block exists");
	return source;
}

function boardFixture() {
	return {
		contexts: [
			{
				id: "working",
				name: "Working",
				sessions: [
					{
						id: "session-1",
						name: "Sheet migration",
						status: "running",
						lastActivityAt: "2026-07-07T12:00:00.000Z",
					},
				],
			},
		],
	};
}

test("React session fullscreen is a controlled Radix Sheet with direct toolbar buttons", () => {
	const app = read("react-app/src/App.tsx");
	const sheet = read("react-app/src/components/ui/sheet.tsx");
	const lifecycle = read("react-app/src/state/usePaneTerminalLifecycle.ts");
	const source = sessionPaneSource();

	assert.match(app, /import \{ Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger \} from "@\/components\/ui\/sheet";/);
	assert.match(sheet, /import \* as SheetPrimitive from "@radix-ui\/react-dialog";/);
	assert.match(sheet, /export const Sheet = SheetPrimitive\.Root;/);
	assert.match(source, /<Sheet open=\{terminal\.fullscreen\} onOpenChange=\{terminal\.setFullscreen\}>/);
	assert.match(source, /<SheetTrigger asChild>\s*<ToolbarButton[\s\S]*aria-label="Expand session view"[\s\S]*aria-expanded=\{terminal\.fullscreen\}/);
	assert.match(source, /<SheetClose asChild>\s*<ToolbarButton[\s\S]*aria-label="Exit full session view"[\s\S]*aria-expanded=\{terminal\.fullscreen\}/);
	assert.match(lifecycle, /const \[fullscreen, setFullscreen\] = useState\(false\)/);
	assert.match(lifecycle, /setFullscreen\(false\);/);

	assert.doesNotMatch(source, /onClick=\{\(\) => terminal\.setFullscreen\(true\)\}/);
	assert.doesNotMatch(source, /onClick=\{\(\) => terminal\.setFullscreen\(false\)\}/);
	assert.doesNotMatch(source, /toggleFullscreen/);
	assert.doesNotMatch(lifecycle, /toggleFullscreen/);
});

test("Sheet dismissal belongs to Radix onOpenChange instead of custom document handlers", () => {
	const app = read("react-app/src/App.tsx");
	const sheet = read("react-app/src/components/ui/sheet.tsx");
	const lifecycle = read("react-app/src/state/usePaneTerminalLifecycle.ts");
	const source = sessionPaneSource();
	const surface = `${source}\n${sheet}\n${lifecycle}`;

	assert.match(source, /<Sheet open=\{terminal\.fullscreen\} onOpenChange=\{terminal\.setFullscreen\}>/);
	assert.match(sheet, /<SheetPrimitive\.Overlay className="session-fullscreen-scrim" \/>/);
	assert.match(sheet, /<SheetPrimitive\.Content ref=\{ref\} className=\{cn\("sheet-content", className\)\} \{\.\.\.props\}>/);
	assert.doesNotMatch(surface, /document\.addEventListener\(/);
	assert.doesNotMatch(surface, /event\.key === "Escape"|event\.key === 'Escape'|key:\s*"Escape"/);
	assert.doesNotMatch(surface, /onEscapeKeyDown|onPointerDownOutside|onInteractOutside/);
	assert.doesNotMatch(app, /fullscreenDismiss|dismissFullscreen|closeFullscreen/);
});

test("Normal and fullscreen session panels render from one terminal lifecycle", () => {
	const source = sessionPaneSource();

	assert.equal([...source.matchAll(/usePaneTerminalLifecycle\(session, invokeTend\)/g)].length, 1);
	assert.equal([...source.matchAll(/function renderSessionPanel\(fullscreenControl: ReactNode\)/g)].length, 1);
	assert.equal([...source.matchAll(/\{renderSessionPanel\(/g)].length, 2);
	assert.equal([...source.matchAll(/<TerminalWell terminal=\{terminal\.terminals\.agent\}/g)].length, 1);
	assert.equal([...source.matchAll(/<TerminalWell terminal=\{terminal\.terminals\.shell\}/g)].length, 1);
	assert.match(source, /\{renderSessionPanel\([\s\S]*<SheetTrigger asChild>[\s\S]*aria-label="Expand session view"[\s\S]*\)\}\s*<SheetContent/);
	assert.match(source, /<SheetContent className="session-fullscreen-content">[\s\S]*\{renderSessionPanel\([\s\S]*<SheetClose asChild>[\s\S]*aria-label="Exit full session view"/);
});

test("Terminal requests keep agent and side-shell identities distinct across fullscreen copies", () => {
	const pane = buildSessionPane({
		board: boardFixture(),
		contextId: "working",
		sessionId: "session-1",
		paneId: "pane-9",
		now: Date.parse("2026-07-07T12:01:00.000Z"),
	});

	assert.ok(pane);
	assert.equal(agentTerminalId("pane-9"), "pane:pane-9");
	assert.equal(shellTerminalId("pane-9"), "pane:pane-9:shell");
	assert.notEqual(pane.terminals.agent.terminalId, pane.terminals.shell.terminalId);
	assert.notEqual(pane.terminals.agent.key, pane.terminals.shell.key);

	const agentAttach = buildTerminalAttachRequest(pane, {
		role: pane.terminals.agent.role,
		terminalId: pane.terminals.agent.terminalId,
	});
	const shellAttach = buildTerminalAttachRequest(pane, {
		role: pane.terminals.shell.role,
		terminalId: pane.terminals.shell.terminalId,
	});

	assert.deepEqual(agentAttach, {
		sessionId: "session-1",
		cols: 100,
		rows: 28,
		restartIfNotRunning: true,
		terminalId: "pane:pane-9",
	});
	assert.deepEqual(shellAttach, {
		sessionId: "session-1",
		cols: 100,
		rows: 28,
		restartIfNotRunning: true,
		role: "shell",
		terminalId: "pane:pane-9:shell",
	});

	const agent = { sessionId: pane.id, terminalId: pane.terminals.agent.terminalId };
	const shell = { sessionId: pane.id, terminalId: pane.terminals.shell.terminalId };
	assert.deepEqual(buildTerminalWriteRequest(agent, "agent\r"), {
		sessionId: "session-1",
		terminalId: "pane:pane-9",
		data: "agent\r",
	});
	assert.deepEqual(buildTerminalWriteRequest(shell, "shell\r"), {
		sessionId: "session-1",
		terminalId: "pane:pane-9:shell",
		data: "shell\r",
	});
	assert.deepEqual(buildTerminalCloseRequest(shell), {
		sessionId: "session-1",
		terminalId: "pane:pane-9:shell",
	});

	const registry = new Map([
		["agent", { terminal: agent }],
		["shell", { terminal: shell }],
	]);
	assert.deepEqual(
		routeTerminalEvent(
			{ sessionId: "session-1", terminalId: "pane:pane-9", event: { type: "output", data: "agent" } },
			registry,
		),
		{ terminalId: "agent", action: { kind: "output", data: "agent" } },
	);
	assert.deepEqual(
		routeTerminalEvent(
			{ sessionId: "session-1", terminalId: "pane:pane-9:shell", event: { type: "output", data: "shell" } },
			registry,
		),
		{ terminalId: "shell", action: { kind: "output", data: "shell" } },
	);
});
