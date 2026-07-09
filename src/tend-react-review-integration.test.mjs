import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync("react-app/src/App.tsx", "utf8");
const hook = readFileSync("react-app/src/state/useSessionReview.ts", "utf8");
const surface = readFileSync("react-app/src/state/reviewDocsSurface.js", "utf8");

test("React review snapshot lifecycle is cancellable, refreshable, and session-keyed", () => {
	assert.match(hook, /loadReviewSnapshot\(invokeTend, sessionId\)/);
	assert.match(hook, /let cancelled = false/);
	assert.match(hook, /if \(cancelled\) return/);
	assert.match(hook, /return \(\) => \{\s*cancelled = true/);
	assert.match(hook, /setRefreshRevision\(\(value\) => value \+ 1\)/);
	assert.match(hook, /if \(!enabled\) return/);
	assert.match(hook, /\[enabled, invokeTend, refreshRevision, sessionId\]/);
});

test("React review renders the canonical diff model and real source controls", () => {
	assert.match(app, /import \{ parseUnifiedDiff \} from "\.\.\/\.\.\/packages\/core\/src\/diff-doc\.js"/);
	assert.match(app, /useSessionReview\(session\.id, invokeTend, terminal\.surface === "review"\)/);
	assert.match(app, /review\.sources\.map/);
	assert.match(app, /parseUnifiedDiff\(activeSource\?\.diff \?\? ""\)/);
	assert.match(app, /Diff truncated — decisions are disabled/);
	assert.doesNotMatch(app, /Diff snapshot pending/);
});

test("React review submits durable feedback and exact-hash decisions", () => {
	assert.match(app, /buildReviewFeedbackRequest\(session\.id, activeSource, drafts\)/);
	assert.match(app, /tend_session_feedback/);
	assert.match(app, /response\.data\?\.delivered === false/);
	assert.match(app, /Saved \$\{count\} comment[\s\S]*the agent will see it on next start/);
	assert.match(app, /buildReviewDecisionRequest\(session\.id, activeSource, decision\)/);
	assert.match(app, /tend_session_review_decide/);
	assert.match(app, /response\.code === "STALE_REVIEW_DIFF"/);
	assert.match(app, /Refresh before deciding again/);
	assert.match(app, /Reject &amp; restore/);
	assert.equal([...app.matchAll(/window\.confirm\(/g)].length >= 3, true, "session stop plus two reject confirmations");
});

test("Docs stays honestly unavailable while its safe renderer is not ported", () => {
	assert.match(surface, /Rich review docs are not available in the React renderer yet/);
	assert.match(surface, /published documents remain safely stored in the session workspace/);
});
