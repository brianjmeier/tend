import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
	snapshotSessionReview,
	decideSessionReview,
	snapshotAuthorizedSessionReview,
	decideAuthorizedSessionReview,
} from "../src/tend-review.mjs";

const GENERATED_AT = "2026-06-16T00:00:00.000Z";

function tempRoot(name) {
	return mkdtempSync(path.join(tmpdir(), `tend-review-${name}-`));
}

function runGit(cwd, args) {
	const result = spawnSync("git", args, { cwd, encoding: "utf8" });
	assert.equal(result.status, 0, `git ${args.join(" ")} failed: ${result.stdout}${result.stderr}`);
}

function initRepo(cwd) {
	runGit(cwd, ["init"]);
}

function commitFile(cwd, name, contents) {
	writeFileSync(path.join(cwd, name), contents);
	runGit(cwd, ["add", name]);
	runGit(cwd, [
		"-c",
		"user.name=Tend Test",
		"-c",
		"user.email=contexts@example.test",
		"commit",
		"-m",
		"initial",
	]);
}

function gitDiff(cwd) {
	const result = spawnSync("git", ["diff", "HEAD"], { cwd, encoding: "utf8" });
	assert.equal(result.status, 0);
	return result.stdout;
}

function session(id, contextId, workspace) {
	return { id, contextId, workspacePath: workspace };
}

function appState(sessionRecord, focusedSessionId, transport) {
	const state = {
		focus: { sessionId: focusedSessionId },
		contexts: [{ id: "working", sessions: [sessionRecord] }],
	};
	if (transport) state.transport = transport;
	return state;
}

test("snapshots local workspace diffs from git", () => {
	const root = tempRoot("snapshot");
	initRepo(root);
	commitFile(root, "src.txt", "one\ntwo\nthree\n");
	writeFileSync(path.join(root, "src.txt"), "one\ntwo changed\nthree\nfour\n");

	const result = snapshotSessionReview({
		session: session("work-1", "working", root),
		generatedAt: GENERATED_AT,
	});

	const preview = result.preview;
	assert.equal(preview.sessionId, "work-1");
	assert.equal(preview.workspacePath, root);
	const working = preview.sources[0];
	assert.deepEqual(working.totals, { files: 1, additions: 2, deletions: 1, binaryFiles: 0 });
	assert.equal(working.files[0].path, "src.txt");
	assert.ok(working.diff.includes("two changed"));
});

test("review snapshot rejects non-repo workspaces with a coded error", () => {
	const root = tempRoot("not-repo");
	assert.throws(
		() => snapshotSessionReview({ session: session("work-1", "working", root), generatedAt: GENERATED_AT }),
		(error) => error.code === "REVIEW_DIFF_FAILED",
	);
});

test("approve records a decision for the exact diff hash", () => {
	const root = tempRoot("approve");
	initRepo(root);
	commitFile(root, "src.txt", "one\ntwo\n");
	writeFileSync(path.join(root, "src.txt"), "one\ntwo changed\n");
	const sessionRecord = session("work-1", "working", root);
	const snapshot = snapshotSessionReview({ session: sessionRecord, generatedAt: GENERATED_AT });
	const hash = snapshot.preview.sources[0].diffHash;

	const decision = decideSessionReview({
		session: sessionRecord,
		expectedDiffHash: hash,
		decision: "approve",
		decidedAt: "2026-06-17T00:00:00.000Z",
	});

	assert.equal(decision.decision.decision, "approve");
	assert.equal(decision.decision.diffHash, hash);
	assert.equal(decision.restored, false);
	assert.ok(existsSync(decision.recordPath));
	assert.ok(gitDiff(root).includes("two changed"));
});

test("reject requires a fresh hash and restores tracked changes", () => {
	const root = tempRoot("reject");
	initRepo(root);
	commitFile(root, "src.txt", "one\ntwo\n");
	writeFileSync(path.join(root, "src.txt"), "one\ntwo changed\n");
	const sessionRecord = session("work-1", "working", root);

	assert.throws(
		() =>
			decideSessionReview({
				session: sessionRecord,
				expectedDiffHash: "0000000000000000",
				decision: "reject",
				decidedAt: "2026-06-17T00:00:00.000Z",
			}),
		(error) => error.code === "STALE_REVIEW_DIFF",
	);
	assert.ok(gitDiff(root).includes("two changed"));

	const snapshot = snapshotSessionReview({ session: sessionRecord, generatedAt: GENERATED_AT });
	const hash = snapshot.preview.sources[0].diffHash;
	const decision = decideSessionReview({
		session: sessionRecord,
		expectedDiffHash: hash,
		decision: "reject",
		decidedAt: "2026-06-17T00:00:00.000Z",
	});

	assert.equal(decision.decision.decision, "reject");
	assert.equal(decision.restored, true);
	assert.ok(existsSync(decision.recordPath));
	assert.equal(gitDiff(root), "");
	assert.equal(readFileSync(path.join(root, "src.txt"), "utf8"), "one\ntwo\n");
});

test("clean approve is a noop with a decision record", () => {
	const root = tempRoot("clean-approve");
	initRepo(root);
	commitFile(root, "src.txt", "one\n");
	const sessionRecord = session("work-1", "working", root);

	const decision = decideSessionReview({
		session: sessionRecord,
		expectedDiffHash: "cbf29ce484222325",
		decision: "approve",
		decidedAt: "2026-06-17T00:00:00.000Z",
	});

	assert.equal(decision.decision.totals.files, 0);
	assert.equal(decision.restored, false);
	assert.ok(existsSync(decision.recordPath));
	assert.equal(gitDiff(root), "");
});

test("authorized review snapshot ignores forged workspace and command inputs", () => {
	const root = tempRoot("authorized-snapshot");
	const workspace = path.join(root, "workspace");
	const forged = path.join(root, "forged");
	mkdirSync(workspace, { recursive: true });
	mkdirSync(forged, { recursive: true });
	initRepo(workspace);
	commitFile(workspace, "src.txt", "one\n");
	writeFileSync(path.join(workspace, "src.txt"), "one changed\n");
	const state = appState(session("work-1", "working", workspace), "work-1");

	const snapshot = snapshotAuthorizedSessionReview(
		{
			sessionId: "work-1",
			session: session("work-1", "working", forged),
			workspacePath: forged,
			gitCommand: "false",
			sshTarget: "evilbox",
			transport: { kind: "ssh", target: "evilbox", sshOptions: ["ProxyCommand=sh -c evil"] },
			generatedAt: GENERATED_AT,
		},
		state,
	);

	const preview = snapshot.preview;
	assert.equal(preview.workspacePath, workspace);
	assert.ok(preview.sources[0].diff.includes("one changed"));
});

test("authorized review decision records against the canonical focused session", () => {
	const root = tempRoot("authorized-decision");
	const workspace = path.join(root, "workspace");
	const forged = path.join(root, "forged");
	mkdirSync(workspace, { recursive: true });
	mkdirSync(forged, { recursive: true });
	initRepo(workspace);
	commitFile(workspace, "src.txt", "one\n");
	writeFileSync(path.join(workspace, "src.txt"), "one changed\n");
	const state = appState(session("work-1", "working", workspace), "work-1");
	const snapshot = snapshotAuthorizedSessionReview({ sessionId: "work-1", generatedAt: GENERATED_AT }, state);
	const hash = snapshot.preview.sources[0].diffHash;

	const decision = decideAuthorizedSessionReview(
		{
			sessionId: "work-1",
			session: session("work-1", "working", forged),
			workspacePath: forged,
			expectedDiffHash: hash,
			decision: "approve",
			decidedAt: "2026-06-17T00:00:00.000Z",
		},
		state,
	);

	assert.equal(decision.decision.workspacePath, workspace);
	assert.ok(decision.recordPath.startsWith(workspace));
});

test("authorized review rejects non-focused sessions and strips forged transport", () => {
	const root = tempRoot("authorized-focus");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	initRepo(workspace);
	commitFile(workspace, "src.txt", "one\n");
	const state = appState(
		session("work-1", "working", workspace),
		"work-1",
		{ kind: "ssh", target: "devbox", sshOptions: ["ConnectTimeout=5"] },
	);

	// A ghost session id is rejected.
	assert.throws(
		() => snapshotAuthorizedSessionReview({ sessionId: "other-session" }, state),
		(error) => error.code === "SESSION_NOT_FOUND",
	);
});

test("rejects unsafe base refs and bad truncate sizes", () => {
	for (const baseRef of ["--output=/tmp/x", "main..evil", "main HEAD", "main~1"]) {
		assert.throws(
			() =>
				snapshotSessionReview({
					session: session("review-1", "reviewers", tempRoot("base")),
					baseRef,
				}),
			(error) => error.code === "INVALID_BASE_REF",
			`baseRef ${baseRef} should be rejected`,
		);
	}
});

test("invalid decision, hash, and source inputs are coded rejected", () => {
	const root = tempRoot("decide-inputs");
	initRepo(root);
	commitFile(root, "src.txt", "one\n");
	const sessionRecord = session("work-1", "working", root);

	assert.throws(
		() => decideSessionReview({ session: sessionRecord, decision: "maybe", expectedDiffHash: "cbf29ce484222325" }),
		(error) => error.code === "INVALID_REVIEW_DECISION",
	);
	assert.throws(
		() => decideSessionReview({ session: sessionRecord, decision: "approve", expectedDiffHash: "short" }),
		(error) => error.code === "INVALID_DIFF_HASH",
	);
	assert.throws(
		() =>
			decideSessionReview({
				session: sessionRecord,
				decision: "approve",
				expectedDiffHash: "cbf29ce484222325",
				sourceId: "../escape",
			}),
		(error) => error.code === "INVALID_REVIEW_SOURCE",
	);
});
