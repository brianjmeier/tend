/**
 * Provisioning bundle smoke — the shipped CLI must run from a bare directory.
 *
 * `tend_provision.rs` pushes exactly two text files to a remote:
 * `$HOME/.local/bin/tend` (raw tools/tend) and `$HOME/.local/bin/
 * tend-runtime.mjs` (the bun bundle of tools/tend-runtime.mjs, built by
 * src-tauri/build.rs). This test reproduces that layout — bundle the runtime,
 * copy the launcher next to it in a temp dir, run `tend help` — so a
 * cross-directory import can never again ship a runtime that dies with
 * ERR_MODULE_NOT_FOUND on a freshly provisioned remote (the exact break the
 * B0 audit found on main after the reimagine merge).
 */

import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("bundled tend CLI is self-contained (provisioned-remote layout)", () => {
	const dir = mkdtempSync(path.join(tmpdir(), "tend-provision-smoke-"));
	try {
		const bundle = spawnSync(
			"bun",
			["build", "tend-runtime.mjs", "--target", "node", "--outfile", path.join(dir, "tend-runtime.mjs")],
			{ cwd: path.join(ROOT, "tools"), encoding: "utf8", timeout: 60_000 },
		);
		assert.equal(bundle.status, 0, `bun build failed:\n${bundle.stderr}`);
		copyFileSync(path.join(ROOT, "tools", "tend"), path.join(dir, "tend"));

		const run = spawnSync(process.execPath, ["tend", "help"], {
			cwd: dir,
			encoding: "utf8",
			timeout: 30_000,
			env: { ...process.env, HOME: dir },
		});
		assert.equal(run.status, 0, `tend help failed from bare dir:\nstdout: ${run.stdout}\nstderr: ${run.stderr}`);
		assert.match(run.stdout, /Usage:/, "usage banner should print");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
