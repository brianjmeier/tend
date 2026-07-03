import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { postSessionFeedback, postAuthorizedSessionFeedback } from "../src/tend-feedback.mjs";

const POSTED_AT = "2026-06-18T00:00:00.000Z";
const MAX_ITEMS = 200;
const MAX_ITEM_TEXT = 10_000;

function tempRoot(name) {
	return mkdtempSync(path.join(tmpdir(), `tend-feedback-${name}-`));
}

function session(id, contextId, workspace) {
	return { id, contextId, workspacePath: workspace };
}

function appState(sessionRecord, focusedSessionId, transport) {
	const state = {
		focus: { sessionId: focusedSessionId },
		contexts: [{ id: "reviewers", sessions: [sessionRecord] }],
	};
	if (transport) state.transport = transport;
	return state;
}

function sampleFeedback(itemCount) {
	const items = Array.from({ length: itemCount }, (_, n) => ({
		id: `fb-${n}`,
		kind: "comment",
		anchor: { file: "src/app.js", side: "new", lineStart: 10, lineEnd: 12 },
		text: `comment ${n}`,
	}));
	return { source: "code-review", diffHash: "0123456789abcdef", items };
}

function feedbackRequest(sessionRecord, workspace, feedback) {
	return { session: sessionRecord, workspacePath: workspace, feedback, postedAt: POSTED_AT };
}

// A scripted send runner: records every plan and returns a canned output.
function okRunner() {
	const seen = [];
	return { seen, run: (plan) => (seen.push(plan), { success: true, stdout: "{}", stderr: "" }) };
}

function failingRunner() {
	const seen = [];
	return { seen, run: (plan) => (seen.push(plan), { success: false, stdout: "", stderr: "session is not alive" }) };
}

function readJournalLines(stateDir) {
	const dir = path.join(stateDir, "journal");
	const records = [];
	let names;
	try {
		names = readdirSync(dir).sort();
	} catch {
		return records;
	}
	for (const name of names) {
		const text = readFileSync(path.join(dir, name), "utf8");
		for (const line of text.split("\n")) {
			if (!line.trim()) continue;
			records.push(JSON.parse(line));
		}
	}
	return records;
}

test("persists ledger and delivers prompt with journal line", () => {
	const root = tempRoot("happy");
	const workspace = path.join(root, "workspace");
	const stateDir = path.join(root, "state");
	mkdirSync(workspace, { recursive: true });
	const request = {
		session: session("work-1", "reviewers", workspace),
		workspacePath: workspace,
		stateDir,
		feedback: sampleFeedback(2),
		postedAt: POSTED_AT,
	};
	const runner = okRunner();
	const result = postSessionFeedback(request, runner);

	assert.equal(result.delivered, true);
	const recordPath = result.recordPath;
	assert.ok(recordPath.startsWith(workspace));
	assert.ok(recordPath.endsWith("-2items.json"));
	assert.ok(recordPath.includes(path.join(".pi", "review-feedback")));

	const stored = JSON.parse(readFileSync(recordPath, "utf8"));
	assert.equal(stored.kind, "tend-review-feedback");
	assert.equal(stored.sessionId, "work-1");
	assert.equal(stored.contextId, "reviewers");
	assert.equal(stored.source, "code-review");
	assert.equal(stored.feedback.items.length, 2);

	const records = readJournalLines(stateDir);
	assert.equal(records.length, 1);
	const entry = records[0];
	assert.equal(entry.v, 1);
	assert.equal(entry.class, "event");
	assert.equal(entry.kind, "feedback_posted");
	assert.equal(entry.actor.type, "user");
	assert.equal(entry.sessionId, "work-1");
	assert.equal(entry.data.source, "code-review");
	assert.equal(entry.data.items, 2);
	assert.equal(entry.data.recordPath, ".pi/review-feedback/work-1-2026-06-18t00-00-00.000z-2items.json");
});

test("delivers the exact send argv and prompt line", () => {
	const root = tempRoot("argv");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const request = feedbackRequest(session("work-1", "reviewers", workspace), workspace, sampleFeedback(3));
	const runner = okRunner();
	postSessionFeedback(request, runner);

	assert.equal(runner.seen.length, 1);
	const plan = runner.seen[0];
	assert.equal(plan.command, "tend");
	assert.equal(plan.args[0], "send");
	assert.equal(plan.args[1], "work-1");
	assert.equal(
		plan.args[2],
		"Human review feedback (3 items) recorded at .pi/review-feedback/work-1-2026-06-18t00-00-00.000z-3items.json. Read it now and address each item; anchors reference file:line ranges in your working diff and block ids in your published review docs. Republish affected docs marking addressed items.",
	);
});

test("delivery failure is not a command failure", () => {
	const root = tempRoot("dead");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const request = feedbackRequest(session("work-1", "reviewers", workspace), workspace, sampleFeedback(1));
	const result = postSessionFeedback(request, failingRunner());

	assert.equal(result.delivered, false);
	assert.equal(result.deliveryError, "session is not alive");
	assert.ok(readFileSync(result.recordPath, "utf8").length > 0);
});

test("journal write failure does not fail the command", () => {
	const root = tempRoot("bad-journal");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const blocker = path.join(root, "blocker");
	writeFileSync(blocker, "not a dir");
	const request = {
		session: session("work-1", "reviewers", workspace),
		workspacePath: workspace,
		stateDir: path.join(blocker, "state"),
		feedback: sampleFeedback(1),
		postedAt: POSTED_AT,
	};
	const result = postSessionFeedback(request, okRunner());
	assert.equal(result.delivered, true);
	assert.ok(readFileSync(result.recordPath, "utf8").length > 0);
});

test("oversized item count, text, and bytes are coded rejected", () => {
	const root = tempRoot("oversize");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const runner = okRunner();

	assert.throws(
		() => postSessionFeedback(feedbackRequest(session("work-1", "reviewers", workspace), workspace, sampleFeedback(MAX_ITEMS + 1)), runner),
		(error) => error.code === "INVALID_FEEDBACK_ITEMS",
	);
	assert.throws(
		() => postSessionFeedback(feedbackRequest(session("work-1", "reviewers", workspace), workspace, sampleFeedback(0)), runner),
		(error) => error.code === "INVALID_FEEDBACK_ITEMS",
	);

	const longText = feedbackRequest(session("work-1", "reviewers", workspace), workspace, {
		source: "doc",
		items: [{ id: "fb-1", kind: "comment", text: "x".repeat(MAX_ITEM_TEXT + 1) }],
	});
	assert.throws(
		() => postSessionFeedback(longText, runner),
		(error) => error.code === "FEEDBACK_ITEM_TOO_LONG",
	);

	const bigItems = Array.from({ length: 30 }, (_, n) => ({ id: `fb-${n}`, kind: "comment", text: "y".repeat(MAX_ITEM_TEXT) }));
	const big = feedbackRequest(session("work-1", "reviewers", workspace), workspace, { source: "doc", items: bigItems });
	assert.throws(
		() => postSessionFeedback(big, runner),
		(error) => error.code === "FEEDBACK_PAYLOAD_TOO_LARGE",
	);
});

test("bad source and kind are coded rejected", () => {
	const root = tempRoot("enums");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const runner = okRunner();

	assert.throws(
		() =>
			postSessionFeedback(
				feedbackRequest(session("work-1", "reviewers", workspace), workspace, {
					source: "evil",
					items: [{ id: "fb-1", kind: "comment", text: "hi" }],
				}),
				runner,
			),
		(error) => error.code === "INVALID_FEEDBACK_SOURCE",
	);
	assert.throws(
		() =>
			postSessionFeedback(
				feedbackRequest(session("work-1", "reviewers", workspace), workspace, {
					source: "doc",
					items: [{ id: "fb-1", kind: "exec", text: "hi" }],
				}),
				runner,
			),
		(error) => error.code === "INVALID_FEEDBACK_ITEM_KIND",
	);
});

test("authorized feedback ignores forged workspace and transport", () => {
	const root = tempRoot("authorized");
	const workspace = path.join(root, "workspace");
	const forged = path.join(root, "forged");
	mkdirSync(workspace, { recursive: true });
	mkdirSync(forged, { recursive: true });
	const state = appState(session("work-1", "reviewers", workspace), "work-1");

	// A forged sshTarget must be stripped by authz; because it is stripped, the
	// request resolves LOCAL and the ledger lands in the canonical workspace.
	const result = postAuthorizedSessionFeedback(
		{
			sessionId: "work-1",
			session: session("work-1", "reviewers", forged),
			workspacePath: forged,
			feedback: sampleFeedback(1),
			postedAt: POSTED_AT,
		},
		state,
		{ ...process.env, PI_TEND_BOARD_COMMAND: "true" },
	);
	assert.ok(result.recordPath.startsWith(workspace));
});

test("a non-focused (absent) session is rejected", () => {
	const root = tempRoot("nonfocus");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const state = appState(session("work-1", "reviewers", workspace), "work-1");
	assert.throws(
		() => postAuthorizedSessionFeedback({ sessionId: "ghost", feedback: sampleFeedback(1) }, state),
		(error) => error.code === "SESSION_NOT_FOUND",
	);
});

test("ledger filename is sanitized and symlink guarded", () => {
	const root = tempRoot("symlink");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const request = {
		session: session("work-1", "reviewers", workspace),
		workspacePath: workspace,
		feedback: sampleFeedback(1),
		postedAt: "../../etc/passwd",
	};
	const result = postSessionFeedback(request, okRunner());
	const recordPath = result.recordPath;
	assert.ok(recordPath.startsWith(path.join(workspace, ".pi", "review-feedback")));
	const fileName = path.basename(recordPath);
	assert.ok(!fileName.includes("/"));
	assert.ok(!fileName.includes("\\"));
	assert.ok(fileName.includes("etc-passwd"));
	assert.equal(path.dirname(recordPath), path.join(workspace, ".pi", "review-feedback"));

	// A symlinked .pi is refused.
	const workspace2 = path.join(root, "workspace2");
	mkdirSync(workspace2, { recursive: true });
	const elsewhere = path.join(root, "elsewhere");
	mkdirSync(elsewhere, { recursive: true });
	symlinkSync(elsewhere, path.join(workspace2, ".pi"));
	assert.throws(
		() => postSessionFeedback(feedbackRequest(session("work-2", "reviewers", workspace2), workspace2, sampleFeedback(1)), okRunner()),
		(error) => error.code === "FEEDBACK_STORE_UNSAFE",
	);
});

function answerFeedback(docId, blocks) {
	const items = blocks.map((block, n) => ({
		id: `fb-${n}`,
		kind: "answer",
		anchor: { blockId: block },
		answer: { freeform: `answer ${n}` },
	}));
	return { source: "doc", docId, items };
}

test("answers with a docId emit one ask_answered per distinct block", () => {
	const root = tempRoot("ask-answered");
	const workspace = path.join(root, "workspace");
	const stateDir = path.join(root, "state");
	mkdirSync(workspace, { recursive: true });
	const request = {
		session: session("work-1", "reviewers", workspace),
		workspacePath: workspace,
		stateDir,
		feedback: answerFeedback("doc-abc", ["blk-1", "blk-2", "blk-1"]),
		postedAt: POSTED_AT,
	};
	postSessionFeedback(request, okRunner());

	const records = readJournalLines(stateDir);
	const asks = records.filter((r) => r.kind === "ask_answered");
	assert.equal(asks.length, 2);
	for (const entry of asks) {
		assert.equal(entry.v, 1);
		assert.equal(entry.class, "event");
		assert.equal(entry.actor.type, "user");
		assert.equal(entry.sessionId, "work-1");
		assert.equal(entry.contextId, "reviewers");
		assert.equal(entry.data.docId, "doc-abc");
	}
	const askIds = asks.map((r) => r.data.askId);
	assert.ok(askIds.includes("doc-abc#blk-1"));
	assert.ok(askIds.includes("doc-abc#blk-2"));
});

test("comment-only or missing docId emits no ask_answered", () => {
	const root = tempRoot("no-ask");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	const runner = okRunner();

	const commentsState = path.join(root, "state-comments");
	postSessionFeedback(
		{
			session: session("work-1", "reviewers", workspace),
			workspacePath: workspace,
			stateDir: commentsState,
			feedback: { source: "doc", docId: "doc-abc", items: [{ id: "fb-1", kind: "comment", anchor: { blockId: "blk-1" }, text: "hi" }] },
			postedAt: POSTED_AT,
		},
		runner,
	);
	assert.ok(readJournalLines(commentsState).every((r) => r.kind !== "ask_answered"));

	const noDocState = path.join(root, "state-nodoc");
	postSessionFeedback(
		{
			session: session("work-1", "reviewers", workspace),
			workspacePath: workspace,
			stateDir: noDocState,
			feedback: { source: "doc", items: [{ id: "fb-1", kind: "answer", anchor: { blockId: "blk-1" }, answer: { freeform: "a" } }] },
			postedAt: POSTED_AT,
		},
		runner,
	);
	assert.ok(readJournalLines(noDocState).every((r) => r.kind !== "ask_answered"));
});

test("a rebound remote transport skips the local journal", () => {
	// When authz rebinds a remote (ssh) transport, the local journal write is
	// skipped (remote journal writes belong to the devbox runtime) — no journal
	// line lands even though the local ledger still persists.
	const root = tempRoot("remote");
	const workspace = path.join(root, "workspace");
	const stateDir = path.join(root, "state");
	mkdirSync(workspace, { recursive: true });
	const state = appState(session("work-1", "reviewers", workspace), "work-1", { kind: "ssh", target: "devbox" });
	const result = postAuthorizedSessionFeedback(
		{ sessionId: "work-1", stateDir, feedback: sampleFeedback(1), postedAt: POSTED_AT },
		state,
		{ ...process.env, PI_TEND_BOARD_COMMAND: "true" },
	);
	assert.ok(result.recordPath.startsWith(workspace));
	assert.deepEqual(readJournalLines(stateDir), []);
});
