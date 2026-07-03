import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
	listSessionFiles,
	previewSessionFile,
	listAuthorizedSessionFiles,
	previewAuthorizedSessionFile,
} from "../src/tend-session-files.mjs";
import { focusedSessionRequest } from "../src/tend-authz.mjs";

function tempRoot(name) {
	return mkdtempSync(path.join(tmpdir(), `tend-file-${name}-`));
}

function session(workspace) {
	return { id: "work-1", contextId: "working", workspacePath: workspace };
}

function appState(workspace, sessionId, mutate) {
	const state = {
		focus: { sessionId },
		contexts: [{ id: "working", sessions: [{ id: sessionId, contextId: "working", workspacePath: workspace }] }],
	};
	if (mutate) mutate(state);
	return state;
}

function entryPaths(value) {
	return value.entries.map((entry) => entry.relativePath);
}

test("previews workspace-relative text files", () => {
	const root = tempRoot("text");
	const workspace = path.join(root, "workspace");
	mkdirSync(path.join(workspace, "src"), { recursive: true });
	writeFileSync(path.join(workspace, "src", "app.ts"), "one\ntwo\n");

	const preview = previewSessionFile({
		session: session(workspace),
		relativePath: "src/app.ts",
		generatedAt: "2026-06-17T00:00:00.000Z",
	});

	assert.equal(preview.relativePath, "src/app.ts");
	assert.equal(preview.content, "one\ntwo\n");
	assert.equal(preview.isBinary, false);
	assert.equal(preview.truncated, false);
	assert.equal(preview.sizeBytes, 8);
	assert.equal(preview.generatedAt, "2026-06-17T00:00:00.000Z");
});

test("truncates large text previews", () => {
	const root = tempRoot("truncate");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	writeFileSync(path.join(workspace, "large.txt"), "a".repeat(2048));

	const preview = previewSessionFile({ session: session(workspace), relativePath: "large.txt", maxBytes: 1024 });

	assert.equal(preview.content.length, 1024);
	assert.equal(preview.previewBytes, 1024);
	assert.equal(preview.truncated, true);
});

test("detects binary files without returning content", () => {
	const root = tempRoot("binary");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	writeFileSync(path.join(workspace, "image.bin"), Buffer.from([0, 1, 2, 3]));

	const preview = previewSessionFile({ session: session(workspace), relativePath: "image.bin" });

	assert.equal(preview.isBinary, true);
	assert.equal(preview.content, "");
	assert.equal(preview.previewBytes, 4);
});

test("lists and searches workspace files without noise dirs", () => {
	const root = tempRoot("list");
	const workspace = path.join(root, "workspace");
	mkdirSync(path.join(workspace, "src", "components"), { recursive: true });
	mkdirSync(path.join(workspace, "node_modules", "pkg"), { recursive: true });
	writeFileSync(path.join(workspace, "README.md"), "hello");
	writeFileSync(path.join(workspace, "src", "app.ts"), "app");
	writeFileSync(path.join(workspace, "src", "components", "Button.tsx"), "button");
	writeFileSync(path.join(workspace, "node_modules", "pkg", "app.js"), "noise");

	const browsed = listSessionFiles({ session: session(workspace), generatedAt: "2026-06-17T00:00:00.000Z" });
	assert.equal(browsed.mode, "browse");
	assert.equal(browsed.path, "");
	assert.equal(browsed.generatedAt, "2026-06-17T00:00:00.000Z");
	const browsedPaths = entryPaths(browsed);
	assert.ok(browsedPaths.includes("src"), `got: ${browsedPaths}`);
	assert.ok(browsedPaths.includes("README.md"), `got: ${browsedPaths}`);
	assert.ok(!browsedPaths.some((p) => p.includes("node_modules")), `noise dirs skipped: ${browsedPaths}`);

	const searched = listSessionFiles({ session: session(workspace), query: "APP", limit: 10, maxScan: 20 });
	assert.equal(searched.mode, "search");
	const searchedPaths = entryPaths(searched);
	assert.ok(searchedPaths.includes("src/app.ts"), `got: ${searchedPaths}`);
	assert.ok(!searchedPaths.some((p) => p.includes("node_modules")), `noise dirs skipped: ${searchedPaths}`);
	assert.equal(searched.truncated, false);
});

test("file list respects limit and rejects unsafe paths", () => {
	const root = tempRoot("list-unsafe");
	const workspace = path.join(root, "workspace");
	const outside = path.join(root, "outside");
	mkdirSync(workspace, { recursive: true });
	mkdirSync(outside, { recursive: true });
	writeFileSync(path.join(outside, "secret.txt"), "secret");
	symlinkSync(outside, path.join(workspace, "linked"));
	for (let index = 0; index < 5; index += 1) {
		writeFileSync(path.join(workspace, `match-${index}.txt`), "x");
	}

	const limited = listSessionFiles({ session: session(workspace), query: "match", limit: 2, maxScan: 20 });
	assert.equal(limited.entries.length, 2);
	assert.equal(limited.truncated, true);

	assert.throws(
		() => listSessionFiles({ session: session(workspace), path: "../outside" }),
		(error) => error.code === "WORKSPACE_PATH_ESCAPE",
	);

	assert.throws(
		() => listSessionFiles({ session: session(workspace), path: "linked" }),
		(error) => error.code === "INVALID_FILE_PATH",
	);
});

test("rejects traversal, symlinks, and missing files", () => {
	const root = tempRoot("unsafe");
	const workspace = path.join(root, "workspace");
	const outside = path.join(root, "outside");
	mkdirSync(workspace, { recursive: true });
	mkdirSync(outside, { recursive: true });
	writeFileSync(path.join(outside, "secret.txt"), "secret");
	symlinkSync(outside, path.join(workspace, "linked"));

	assert.throws(
		() => previewSessionFile({ session: session(workspace), relativePath: "../outside/secret.txt" }),
		(error) => error.code === "WORKSPACE_PATH_ESCAPE",
	);
	assert.throws(
		() => previewSessionFile({ session: session(workspace), relativePath: "linked/secret.txt" }),
		(error) => error.code === "WORKSPACE_PATH_ESCAPE",
	);
	assert.throws(
		() => previewSessionFile({ session: session(workspace), relativePath: "missing.txt" }),
		(error) => error.code === "FILE_NOT_FOUND",
	);
});

test("authorized file request prefers session terminalTransport", () => {
	const workspace = path.join(tempRoot("authz-transport"), "ws");
	const state = appState(workspace, "work-1", (s) => {
		s.transport = { kind: "Local" };
		s.contexts[0].sessions[0].terminalTransport = { kind: "Ssh", target: "devbox" };
	});
	const authorized = focusedSessionRequest(
		{ sessionId: "work-1", relativePath: "a.txt" },
		state,
		[],
		["terminalTransport"],
	);
	assert.deepEqual(authorized.transport, { kind: "Ssh", target: "devbox" });
});

test("authorized file commands ignore forged renderer workspace", () => {
	const root = tempRoot("authorized");
	const workspace = path.join(root, "workspace");
	const forged = path.join(root, "forged");
	mkdirSync(workspace, { recursive: true });
	mkdirSync(forged, { recursive: true });
	writeFileSync(path.join(workspace, "allowed.txt"), "allowed");
	writeFileSync(path.join(forged, "secret.txt"), "secret");
	const state = appState(workspace, "work-1");

	const forgedRequest = {
		sessionId: "work-1",
		session: { id: "work-1", contextId: "working", workspacePath: forged },
		workspacePath: forged,
		sshOptions: ["ProxyCommand=evil"],
		relativePath: "secret.txt",
	};
	const authorized = focusedSessionRequest(forgedRequest, state, [], ["terminalTransport"]);
	assert.equal(authorized.sshOptions, undefined);
	assert.equal(authorized.session.workspacePath, workspace);

	assert.throws(
		() => previewAuthorizedSessionFile(forgedRequest, state),
		(error) => error.code === "FILE_NOT_FOUND",
	);

	const listed = listAuthorizedSessionFiles(
		{
			sessionId: "work-1",
			session: { id: "work-1", contextId: "working", workspacePath: forged },
			workspacePath: forged,
			query: "secret",
		},
		state,
	);
	assert.deepEqual(entryPaths(listed), []);

	const allowed = previewAuthorizedSessionFile(
		{ sessionId: "work-1", workspacePath: forged, relativePath: "allowed.txt" },
		state,
	);
	assert.equal(allowed.content, "allowed");
	assert.equal(allowed.workspacePath, workspace);
});

test("authorized file commands require a real board session", () => {
	const root = tempRoot("authorized-focus");
	const workspace = path.join(root, "workspace");
	mkdirSync(workspace, { recursive: true });
	writeFileSync(path.join(workspace, "allowed.txt"), "allowed");
	const state = appState(workspace, "work-1");

	assert.throws(
		() => previewAuthorizedSessionFile({ sessionId: "other-session", relativePath: "allowed.txt" }, state),
		(error) => error.code === "SESSION_NOT_FOUND",
	);
});

test("remote authorized file request is refused locally (native-only leg)", () => {
	// A session whose terminalTransport carries an ssh target rebinds to a remote
	// transport; the local core leg refuses it with the native-only code.
	const workspace = path.join(tempRoot("remote"), "ws");
	const state = appState(workspace, "work-1", (s) => {
		s.contexts[0].sessions[0].terminalTransport = { kind: "Ssh", target: "devbox" };
	});
	assert.throws(
		() => previewAuthorizedSessionFile({ sessionId: "work-1", relativePath: "a.txt" }, state),
		(error) => error.code === "FILE_PREVIEW_NATIVE_ONLY",
	);
});
