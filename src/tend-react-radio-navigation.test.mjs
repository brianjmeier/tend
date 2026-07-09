import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

function blockBetween(source, startNeedle, endNeedle) {
	const start = source.indexOf(startNeedle);
	assert.notEqual(start, -1, `${startNeedle} exists`);
	const end = source.indexOf(endNeedle, start + startNeedle.length);
	assert.notEqual(end, -1, `${endNeedle} exists after ${startNeedle}`);
	return source.slice(start, end);
}

function elementBlock(source, startNeedle, endNeedle) {
	const start = source.indexOf(startNeedle);
	assert.notEqual(start, -1, `${startNeedle} exists`);
	const end = source.indexOf(endNeedle, start + startNeedle.length);
	assert.notEqual(end, -1, `${endNeedle} exists after ${startNeedle}`);
	return source.slice(start, end + endNeedle.length);
}

function cssRule(css, selector) {
	const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = css.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`));
	assert.ok(match, `${selector} rule exists`);
	return match[1];
}

test("Sidebar context RadioGroup selects the clicked full-row context", () => {
	const app = read("react-app/src/App.tsx");
	const shellState = read("react-app/src/state/useTendShellState.ts");
	const radioGroup = read("react-app/src/components/ui/radio-group.tsx");
	const css = read("react-app/src/styles.css");
	const sidebar = blockBetween(app, "function Sidebar", "function ContextButton");
	const contextButton = blockBetween(app, "function ContextButton", "function Workspace");
	const contextRadioItem = elementBlock(contextButton, "<RadioGroupItem", "</RadioGroupItem>");
	const selectContext = blockBetween(shellState, "function selectContext", "function splitContext");

	assert.match(radioGroup, /RadioGroupPrimitive\.Root[\s\S]*\{\.\.\.props\}/);
	assert.match(radioGroup, /RadioGroupPrimitive\.Item[\s\S]*\{\.\.\.props\}/);

	assert.match(sidebar, /<RadioGroup[\s\S]*className="sidebar-contexts"[\s\S]*value=\{activeContext\.id\}[\s\S]*onValueChange=\{selectContext\}[\s\S]*aria-label="Context queue"/);
	assert.match(sidebar, /<ContextButton[\s\S]*context=\{context\}[\s\S]*onSplit=\{splitContext\}/);
	assert.match(selectContext, /const context = findById\(board\.contexts, nextContextId\);[\s\S]*board\.openContext\(context\.id\);/);

	assert.match(contextRadioItem, /<RadioGroupItem[\s\S]*className="sidebar-context-button"[\s\S]*aria-label=\{`Open \$\{context\.label\}: \$\{context\.activeSession\}`\}[\s\S]*value=\{context\.id\}[\s\S]*>[\s\S]*<span className="state-dot"[\s\S]*<span className="sidebar-context-copy">[\s\S]*<strong>\{context\.label\}<\/strong>[\s\S]*<span>\{context\.meta\}<\/span>[\s\S]*<span className="count-chip">\{context\.sessionCount\}<\/span>[\s\S]*<\/RadioGroupItem>/);
	assert.doesNotMatch(contextRadioItem, /onClick=/);

	const rowRule = cssRule(css, ".sidebar-context-row");
	const buttonRule = cssRule(css, ".sidebar-context-button");
	assert.match(rowRule, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*36px;/);
	assert.match(rowRule, /align-items:\s*stretch;/);
	assert.match(buttonRule, /width:\s*100%;/);
	assert.match(buttonRule, /min-height:\s*100%;/);
});

test("Workspace pane RadioGroup selects the clicked pane header", () => {
	const app = read("react-app/src/App.tsx");
	const shellState = read("react-app/src/state/useTendShellState.ts");
	const css = read("react-app/src/styles.css");
	const workspace = blockBetween(app, "function Workspace", "function WorkspacePane");
	const workspacePane = blockBetween(app, "function WorkspacePane", "function SessionPane");
	const paneSelector = elementBlock(workspacePane, "<RadioGroup", "</RadioGroup>");
	const paneRadioItem = elementBlock(workspacePane, "<RadioGroupItem", "</RadioGroupItem>");
	const selectPane = blockBetween(shellState, "function selectPane", "function openSession");

	assert.match(workspace, /<div[\s\S]*className="tend-workspace"[\s\S]*data-n=\{panes\.length\}[\s\S]*data-layout=\{activePane\.layout\}[\s\S]*aria-label="Workspace"/);
	assert.doesNotMatch(workspace, /<RadioGroup[\s\S]*className="tend-workspace"/);
	assert.match(workspace, /<WorkspacePane[\s\S]*pane=\{pane\}[\s\S]*isActive=\{pane\.id === activePane\.id\}/);
	assert.match(workspace, /activePaneId=\{activePane\.id\}/);
	assert.match(workspace, /selectPane=\{selectPane\}/);
	assert.match(selectPane, /const pane = findById\(board\.panes, nextPaneId\);[\s\S]*board\.focusPane\(pane\.id\);/);

	assert.match(paneSelector, /<RadioGroup[\s\S]*className="workspace-pane-selector"[\s\S]*value=\{activePaneId\}[\s\S]*onValueChange=\{selectPane\}[\s\S]*aria-label=\{`\$\{pane\.title\} pane selection`\}/);
	assert.doesNotMatch(paneSelector, /SessionPane|ContextOverview|pane-status-line/);
	assert.match(paneRadioItem, /<RadioGroupItem[\s\S]*className="workspace-pane-head"[\s\S]*aria-label=\{`Focus \$\{pane\.title\}: \$\{pane\.status\}`\}[\s\S]*value=\{pane\.id\}[\s\S]*>[\s\S]*<span className="pane-kicker">\{pane\.kicker\}<\/span>[\s\S]*<strong>\{pane\.title\}<\/strong>[\s\S]*<span>\{pane\.description\}<\/span>[\s\S]*<\/RadioGroupItem>/);
	assert.doesNotMatch(paneRadioItem, /onClick=/);

	const paneRule = cssRule(css, ".workspace-pane");
	const selectorRule = cssRule(css, ".workspace-pane-selector");
	const headRule = cssRule(css, ".workspace-pane-head");
	const emptyPaneRule = cssRule(css, '.workspace-pane[data-level="empty"]::after');
	assert.match(paneRule, /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\);/);
	assert.match(paneRule, /background:\s*var\(--card\);/);
	assert.match(selectorRule, /min-width:\s*0;/);
	assert.match(headRule, /width:\s*100%;/);
	assert.match(headRule, /text-align:\s*left;/);
	assert.match(
		emptyPaneRule,
		/background:[\s\S]*linear-gradient\([\s\S]*linear-gradient\([\s\S]*var\(--card\)\s*;/,
		"the native empty-pane layer paints an opaque theme surface beneath its grid",
	);
	assert.match(emptyPaneRule, /grid-area:\s*2\s*\/\s*1;/, "the canvas occupies the pane's flexible content row");
	assert.match(emptyPaneRule, /opacity:\s*0\.55;/, "the empty canvas grid remains legible on Porcelain");
});

test("Sidebar split pane button is adjacent to context selection and does not select by accident", () => {
	const app = read("react-app/src/App.tsx");
	const contextButton = blockBetween(app, "function ContextButton", "function Workspace");
	const radioItemEnd = contextButton.indexOf("</RadioGroupItem>");
	const splitButton = contextButton.indexOf('className="sidebar-split-button"');
	const rowEnd = contextButton.indexOf("</div>", splitButton);

	assert.ok(radioItemEnd > -1, "context row has a radio item");
	assert.ok(splitButton > radioItemEnd, "split button is after the radio item, not inside it");
	assert.ok(rowEnd > splitButton, "split button stays inside the same context row");

	const splitSurface = contextButton.slice(radioItemEnd + "</RadioGroupItem>".length, rowEnd);
	assert.match(splitSurface, /<Button[\s\S]*className="sidebar-split-button"[\s\S]*size="icon"[\s\S]*aria-label=\{`Open \$\{context\.label\} in a new pane`\}[\s\S]*onClick=\{\(\) => onSplit\(context\.id\)\}/);
	assert.doesNotMatch(splitSurface, /selectContext|activeContext|RadioGroupItem|value=\{context\.id\}/);
});
