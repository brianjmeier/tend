import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_FILE = path.join(DIR, "..", "tools", "tend-runtime.mjs");

function writeJson(file, value) {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function loadRuntime(home) {
	process.env.PI_TEND_HOME = home;
	const url = new URL(pathToFileURL(RUNTIME_FILE));
	url.searchParams.set("home", home);
	url.searchParams.set("t", String(Date.now()));
	return import(url.href);
}

test("CLI runtime moves a session by re-parenting it without changing workspace identity", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-runtime-move-"));
	try {
		writeJson(path.join(home, "contexts", "working.json"), {
			kind: "context",
			id: "working",
			name: "Working",
		});
		writeJson(path.join(home, "contexts", "reviewers.json"), {
			kind: "context",
			id: "reviewers",
			name: "Reviewers",
		});
		writeJson(path.join(home, "sessions", "work-1.json"), {
			id: "work-1",
			contextId: "working",
			sessionKey: "manual:main",
			workspacePath: "/tmp/work-1",
			piSessionFile: "/tmp/work-1.json",
			status: "running",
		});

		const runtime = await loadRuntime(home);
		const moved = runtime.moveSession("work-1", "reviewers");
		const board = runtime.boardRows();

		assert.equal(moved.fromContextId, "working");
		assert.equal(moved.toContextId, "reviewers");
		assert.equal(moved.session.id, "work-1");
		assert.equal(moved.session.contextId, "reviewers");
		assert.equal(moved.session.sessionKey, "manual:main");
		assert.equal(moved.session.workspacePath, "/tmp/work-1");
		assert.equal(moved.session.piSessionFile, "/tmp/work-1.json");
		assert.equal(board.find((context) => context.id === "working").sessionRows.length, 0);
		assert.equal(board.find((context) => context.id === "reviewers").sessionRows[0].id, "work-1");
	} finally {
		delete process.env.PI_TEND_HOME;
		rmSync(home, { recursive: true, force: true });
	}
});

test("CLI runtime rejects moving onto an context with the same session key", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-runtime-move-"));
	try {
		writeJson(path.join(home, "contexts", "working.json"), { kind: "context", id: "working" });
		writeJson(path.join(home, "contexts", "reviewers.json"), { kind: "context", id: "reviewers" });
		writeJson(path.join(home, "sessions", "work-1.json"), {
			id: "work-1",
			contextId: "working",
			sessionKey: "manual:main",
		});
		writeJson(path.join(home, "sessions", "review-1.json"), {
			id: "review-1",
			contextId: "reviewers",
			sessionKey: "manual:main",
		});

		const runtime = await loadRuntime(home);
		assert.throws(
			() => runtime.moveSession("work-1", "reviewers"),
			/move conflict: context reviewers already has session key manual:main/,
		);
	} finally {
		delete process.env.PI_TEND_HOME;
		rmSync(home, { recursive: true, force: true });
	}
});
