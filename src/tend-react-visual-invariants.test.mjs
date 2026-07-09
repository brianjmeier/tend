import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("react-app/src/styles.css", "utf8");
const tokens = readFileSync("styles/base.css", "utf8");
const app = readFileSync("react-app/src/App.tsx", "utf8");

function cssRule(source, selector) {
	const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = source.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`));
	assert.ok(match, `${selector} rule exists`);
	return match[1];
}

test("empty split panes keep a visible themed canvas in the content row", () => {
	const pane = cssRule(css, ".workspace-pane");
	const empty = cssRule(css, '.workspace-pane[data-level="empty"]::after');
	const emptyContent = cssRule(
		css,
		'.workspace-pane[data-level="empty"] > .overview-empty,\n.workspace-pane[data-level="empty"] > .pane-status-line',
	);

	assert.match(pane, /background:\s*var\(--card\);/);
	assert.match(empty, /background:[\s\S]*linear-gradient\([\s\S]*linear-gradient\([\s\S]*var\(--card\)\s*;/);
	assert.match(empty, /grid-area:\s*2\s*\/\s*1;/);
	assert.match(empty, /pointer-events:\s*none;/);
	assert.match(empty, /opacity:\s*0\.55;/);
	assert.match(emptyContent, /grid-area:\s*2\s*\/\s*1;/);
	assert.match(emptyContent, /z-index:\s*1;/);

	assert.match(tokens, /:root\s*\{[\s\S]*--card:\s*var\(--slate-2\);/);
	assert.match(tokens, /:root\[data-theme="porcelain"\]\s*\{[\s\S]*--card:\s*#fcfcfc;/i);
	assert.match(tokens, /:root\[data-theme="graphite"\]\s*\{[\s\S]*--slate-2:\s*#1f1f1f;/i);
});

test("compact operator chrome keeps practical 36px targets", () => {
	for (const selector of [
		".ui-button",
		".sidebar-primary-action",
		".sidebar-footer-button",
		".session-back-button",
		".session-action-button",
		".status-control",
		".ui-button.ui-button-size-compact",
	]) {
		assert.match(cssRule(css, selector), /min-height:\s*36px;/, selector);
	}

	const icon = cssRule(css, ".ui-button.ui-button-size-icon");
	assert.match(icon, /width:\s*36px;/);
	assert.match(icon, /height:\s*36px;/);

	const toastClose = cssRule(css, ".session-notice-close");
	assert.match(toastClose, /width:\s*36px;/);
	assert.match(toastClose, /height:\s*36px;/);

	assert.match(cssRule(css, ".sidebar-context-row"), /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*36px;/);
	assert.match(cssRule(css, ".session-head"), /grid-template-columns:\s*36px\s+minmax\(0,\s*1fr\)\s+auto;/);
	assert.match(cssRule(css, ".tend-statusbar"), /height:\s*40px;/);
});

test("session review and docs respond to pane width, not only viewport width", () => {
	assert.match(cssRule(css, ".session-review-surface"), /grid-template-rows:\s*auto\s+auto\s+minmax\(0,\s*1fr\);/);
	assert.match(css, /\.workspace-pane\s*\{[\s\S]*container-type:\s*inline-size;/);
	assert.match(css, /@container tend-pane \(max-width:\s*560px\)/);
	assert.match(css, /@container tend-pane[\s\S]*\.review-surface-grid,[\s\S]*\.docs-surface-grid[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
});

test("board and context hierarchy stays legible at split widths", () => {
	assert.match(app, /className="board-context-card"\s+data-attention=\{context\.causeRows\.length > 0 \? "true" : "false"\}/);
	assert.match(app, /<span className="board-context-count">\{sessionCountText\(context\.sessionCount\)\}<\/span>/);
	assert.match(app, /className="overview-panel overview-slab"\s+data-cause=\{slab\.cause\}/);

	assert.match(cssRule(css, ".board-context-grid"), /minmax\(min\(100%,\s*230px\),\s*1fr\)/);
	assert.match(cssRule(css, ".board-context-card"), /border:\s*1px solid var\(--border\);/);
	assert.match(cssRule(css, '.board-context-card[data-attention="true"]'), /border-top-color:\s*var\(--bad\);/);
	assert.match(cssRule(css, ".overview-strip span"), /background:\s*var\(--muted\);/);
});

test("blocked terminals reserve content space instead of stretching the error banner", () => {
	assert.match(app, /className="terminal-pane"\s+data-status=\{terminal\.status\}/);
	assert.match(cssRule(css, ".terminal-pane"), /grid-template-rows:\s*auto\s+auto\s+minmax\(0,\s*1fr\)\s+auto;/);
	assert.match(cssRule(css, ".terminal-pane .session-error"), /white-space:\s*normal;/);
	assert.match(cssRule(css, '.terminal-pane[data-status="blocked"] .terminal-output'), /background:[\s\S]*var\(--term-bg\);/);
});

test("review, docs, and connection states have intentional visual containers", () => {
	assert.match(app, /className="review-state-card"\s+data-tone="error"/);
	assert.match(app, /className="review-state-card"\s+data-tone="loading"/);
	assert.match(app, /className="surface-availability"/);
	assert.match(cssRule(css, ".review-state-card"), /border-left:\s*2px solid var\(--border-strong\);/);
	assert.match(cssRule(css, ".surface-availability"), /border-left:\s*2px solid var\(--warn\);/);
	assert.match(cssRule(css, ".connection-state::before"), /border-radius:\s*50%;/);
});

test("session chrome compacts without hiding its primary controls", () => {
	assert.match(css, /@container tend-pane \(max-width:\s*560px\)[\s\S]*\.workspace-pane\[data-level="session"\] \.workspace-pane-head/);
	assert.match(css, /@container tend-pane \(max-width:\s*560px\)[\s\S]*\.session-meta[\s\S]*display:\s*none;/);
	assert.match(css, /@container tend-pane \(max-width:\s*380px\)[\s\S]*\.session-action-button[\s\S]*font-size:\s*var\(--text-xs\);/);
});
