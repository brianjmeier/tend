import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync("react-app/src/App.tsx", "utf8");

test("live Review actions carry their safety gates while Docs explains why it is unavailable", () => {
	const review = app.match(/function ReviewSurfacePanel[\s\S]*?function DocsSurfacePanel/)?.[0] ?? "";
	const docs = app.match(/function DocsSurfacePanel[\s\S]*?function QuestionChoiceSelect/)?.[0] ?? "";

	assert.match(review, /activeSource\.truncated/);
	assert.match(review, /staleDecisionHash === activeSource\?\.diffHash/);
	assert.match(review, /Reject &amp; restore/);
	assert.match(review, /Send to agent/);
	assert.match(docs, /id=\{surface\.availability\.id\}[\s\S]*surface\.availability\.title[\s\S]*surface\.availability\.reason/);
	assert.match(docs, /aria-describedby=\{surface\.availability\.id\}/);
	assert.match(docs, /<ToolbarButton className="review-decision-button" disabled/);
});

test("blocked terminals expose their error and a recovery action", () => {
	const terminal = app.match(/function TerminalWell[\s\S]*?function ContextOverview/)?.[0] ?? "";

	assert.match(terminal, /onRecover: \(\) => void/);
	assert.match(terminal, /terminal\.status === "blocked"/);
	assert.match(terminal, /role="alert"/);
	assert.match(terminal, /terminal\.error \|\| "Terminal could not be attached\."/);
	assert.match(terminal, /Return to context/);
	assert.match(terminal, /onClick=\{onRecover\}/);
});

test("session and empty-pane commands use unambiguous language", () => {
	assert.doesNotMatch(app, /aria-label="Exit session"/);
	assert.doesNotMatch(app, />\s*Exit\s*</);
	assert.match(app, /Back to the context; session keeps running/);
	assert.equal([...app.matchAll(/>\s*Fullscreen\s*</g)].length, 2);
	assert.match(app, /No context open/);
	assert.match(app, /Select a context from the sidebar or create a new context to begin\./);
});
