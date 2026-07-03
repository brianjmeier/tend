import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { WorkspaceUploadError, copyFileToWorkspace, planWorkspaceUpload } from "../src/workspace-upload.mjs";

const NOW = "2026-06-16T12:00:00.000Z";

test("copies binary files into an inert workspace-relative upload path", () => {
	const root = tempRoot("binary");
	try {
		const workspacePath = path.join(root, "workspace");
		const source = path.join(root, "source payload.bin");
		mkdirSync(workspacePath);
		writeFileSync(source, Buffer.from([0, 1, 2, 255, 128, 64]));

		const plan = copyFileToWorkspace({ workspacePath, localPath: source, now: NOW });

		assert.equal(plan.relativePath, "uploads/2026-06-16T12-00-00.000Z-source-payload.bin");
		assert.deepEqual(readFileSync(plan.targetPath), Buffer.from([0, 1, 2, 255, 128, 64]));
		assert.deepEqual(plan.composerReference, {
			path: "uploads/2026-06-16T12-00-00.000Z-source-payload.bin",
			source: "upload",
		});
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("uses collision-safe upload filenames", () => {
	const root = tempRoot("collision");
	try {
		const workspacePath = path.join(root, "workspace");
		const source = path.join(root, "payload.txt");
		mkdirSync(path.join(workspacePath, "uploads"), { recursive: true });
		writeFileSync(source, "new");
		writeFileSync(path.join(workspacePath, "uploads", "2026-06-16T12-00-00.000Z-payload.txt"), "old");

		const plan = copyFileToWorkspace({ workspacePath, localPath: source, now: NOW });

		assert.equal(plan.relativePath, "uploads/2026-06-16T12-00-00.000Z-payload-2.txt");
		assert.equal(readFileSync(plan.targetPath, "utf8"), "new");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("rejects parent traversal, absolute targets, and zellij drop directories", () => {
	const root = tempRoot("target");
	try {
		const workspacePath = path.join(root, "workspace");
		const source = path.join(root, "payload.txt");
		mkdirSync(workspacePath);
		writeFileSync(source, "payload");

		assert.throws(
			() => planWorkspaceUpload({ workspacePath, localPath: source, targetDir: "../outside", now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "WORKSPACE_PATH_ESCAPE",
		);
		assert.throws(
			() => planWorkspaceUpload({ workspacePath, localPath: source, targetDir: "..\\outside", now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "WORKSPACE_PATH_ESCAPE",
		);
		assert.throws(
			() => planWorkspaceUpload({ workspacePath, localPath: source, targetDir: "/tmp/outside", now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "WORKSPACE_PATH_ESCAPE",
		);
		assert.throws(
			() => planWorkspaceUpload({ workspacePath, localPath: source, targetDir: ".local/share/zellij-drop", now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "INVALID_TARGET_DIR",
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("rejects symlink workspace roots, parent directories, source files, and targets", () => {
	const root = tempRoot("symlink");
	try {
		const actualWorkspace = path.join(root, "actual-workspace");
		const workspaceLink = path.join(root, "workspace-link");
		const outside = path.join(root, "outside");
		const source = path.join(root, "payload.txt");
		mkdirSync(actualWorkspace);
		mkdirSync(outside);
		writeFileSync(source, "payload");
		symlinkSync(actualWorkspace, workspaceLink);

		assert.throws(
			() => planWorkspaceUpload({ workspacePath: workspaceLink, localPath: source, now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "INVALID_WORKSPACE",
		);

		const sourceLink = path.join(root, "source-link.txt");
		symlinkSync(source, sourceLink);
		assert.throws(
			() => planWorkspaceUpload({ workspacePath: actualWorkspace, localPath: sourceLink, now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "INVALID_SOURCE_FILE",
		);

		symlinkSync(outside, path.join(actualWorkspace, "uploads"));
		assert.throws(
			() => copyFileToWorkspace({ workspacePath: actualWorkspace, localPath: source, now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "WORKSPACE_PATH_ESCAPE",
		);

		rmSync(path.join(actualWorkspace, "uploads"), { force: true });
		mkdirSync(path.join(actualWorkspace, "uploads"));
		symlinkSync(path.join(outside, "payload.txt"), path.join(actualWorkspace, "uploads", "2026-06-16T12-00-00.000Z-payload.txt"));
		assert.throws(
			() => planWorkspaceUpload({ workspacePath: actualWorkspace, localPath: source, now: NOW }),
			(error) => error instanceof WorkspaceUploadError && error.code === "WORKSPACE_PATH_ESCAPE",
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

function tempRoot(name) {
	return mkdtempSync(path.join(tmpdir(), `pi-workspace-upload-${name}-`));
}
