import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
	transferSessionFileUpload,
	transferAuthorizedSessionFileUpload,
} from "../src/tend-upload-transfer.mjs";

const NOW = "2026-06-16T12:00:00.000Z";

function tempRoot(name) {
	return mkdtempSync(path.join(tmpdir(), `tend-upload-${name}-`));
}

function session(workspace) {
	return { id: "work-1", contextId: "working", workspacePath: workspace };
}

function appState(sessionRecord, focusedSessionId) {
	return {
		focus: { sessionId: focusedSessionId },
		contexts: [{ id: "working", sessions: [sessionRecord] }],
	};
}

// The transfer is inherently remote (SSH stdin stream). A LOCAL request carries
// no ssh target, so the ported validation rejects it with INVALID_SSH_TARGET —
// exactly as the Rust native does. There is no valid local transfer.
test("local upload transfer without an ssh target is rejected with INVALID_SSH_TARGET", () => {
	const root = tempRoot("local");
	const workspace = path.join(root, "workspace");
	const source = path.join(root, "payload.txt");
	mkdirSync(workspace, { recursive: true });
	writeFileSync(source, "payload");

	assert.throws(
		() => transferSessionFileUpload({ session: session(workspace), localPath: source, now: NOW }),
		(error) => error.code === "INVALID_SSH_TARGET",
	);
});

test("transfer rejects an unsafe workspace path before the ssh target check", () => {
	const root = tempRoot("bad-workspace");
	const source = path.join(root, "payload.txt");
	writeFileSync(source, "payload");

	assert.throws(
		() =>
			transferSessionFileUpload({
				session: { id: "work-1", contextId: "working", workspacePath: "../escape" },
				localPath: source,
				now: NOW,
			}),
		(error) => error.code === "WORKSPACE_PATH_ESCAPE",
	);
});

test("transfer rejects a missing source file", () => {
	assert.throws(
		() =>
			transferSessionFileUpload({
				session: { id: "work-1", contextId: "working", workspacePath: "/srv/pi/workspaces/work-1" },
				localPath: "/tmp/does-not-exist-xyz.txt",
				sshTarget: "devbox",
				now: NOW,
			}),
		(error) => error.code === "SOURCE_FILE_NOT_FOUND",
	);
});

test("authorized transfer ignores forged workspace, rebinds canonical session, and stays native-only", () => {
	// The authz rebind strips the forged workspace/transport and rebinds the
	// canonical remote session; the remote leg itself is native, so the ported
	// core path resolves to the native-only sentinel (validation all passes).
	const root = tempRoot("authorized-remote");
	const source = path.join(root, "payload.txt");
	writeFileSync(source, "payload");
	const remoteSession = { id: "work-1", contextId: "working", workspacePath: "/srv/pi/workspaces/work-1" };
	const state = {
		focus: { sessionId: "work-1" },
		contexts: [{ id: "working", sessions: [remoteSession] }],
		transport: { kind: "ssh", target: "devbox", sshOptions: ["ConnectTimeout=5"] },
	};

	assert.throws(
		() =>
			transferAuthorizedSessionFileUpload(
				{
					sessionId: "work-1",
					session: { id: "work-1", contextId: "working", workspacePath: "/tmp/forged" },
					workspacePath: "/tmp/forged",
					localPath: source,
					now: NOW,
					sshTarget: "evilbox",
					transport: { kind: "ssh", target: "evilbox", sshOptions: ["ProxyCommand=sh -c evil"] },
				},
				state,
			),
		(error) => error.code === "UPLOAD_TRANSFER_NATIVE_ONLY",
	);
});

test("authorized transfer rejects a non-focused (absent) session", () => {
	const root = tempRoot("authorized-focus");
	const workspace = path.join(root, "workspace");
	const source = path.join(root, "payload.txt");
	mkdirSync(workspace, { recursive: true });
	writeFileSync(source, "payload");
	const state = appState(session(workspace), "work-1");

	assert.throws(
		() => transferAuthorizedSessionFileUpload({ sessionId: "other-session", localPath: source, now: NOW }, state),
		(error) => error.code === "SESSION_NOT_FOUND",
	);
});
