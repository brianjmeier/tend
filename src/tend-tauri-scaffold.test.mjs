import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("tauri scaffold points at the React renderer and avoids old engine resources", () => {
	const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
	assert.equal(config.productName, "Tend");
	assert.equal(config.identifier, "com.michiadas.tend");
	assert.equal(config.build.frontendDist, "../dist/renderer");
	assert.equal(config.app.withGlobalTauri, true);
	assert.equal(config.app.windows[0].title, "Tend");
	assert.deepEqual(config.bundle.resources ?? {}, {});

	const main = readFileSync("src-tauri/src/main.rs", "utf8");
	assert.match(main, /fn tend_dispatch/);
	assert.match(main, /tend_command_names/);
	assert.match(main, /request\.command == "tend_board_get"/);
	assert.match(main, /request\.command == "tend_session_enter"/);
	assert.match(main, /request\.command == "tend_session_detach"/);
	assert.match(main, /request\.command == "tend_session_move"/);
	assert.match(main, /request\.command == "tend_working_session_prepare"/);
	assert.match(main, /request\.command == "tend_working_session_start"/);
	assert.match(main, /request\.command == "tend_monitor_runtime"/);
	assert.match(main, /request\.command == "tend_scaffold"/);
	assert.match(main, /request\.command == "tend_models"/);
	assert.match(main, /request\.command == "tend_execute_intent"/);
	assert.match(main, /request\.command == "tend_list_prs"/);
	assert.match(main, /request\.command == "tend_ssh_hosts"/);
	assert.match(main, /request\.command == "tend_session_suggest_name"/);
	assert.match(main, /request\.command == "tend_session_rename"/);
	assert.match(main, /request\.command == "tend_session_upload_prepare"/);
	assert.match(main, /request\.command == "tend_session_upload_transfer"/);
	assert.match(main, /request\.command == "tend_session_files_list"/);
	assert.match(main, /request\.command == "tend_session_file_preview"/);
	assert.match(main, /request\.command == "tend_session_review_prepare"/);
	assert.match(main, /request\.command == "tend_session_review_snapshot"/);
	assert.match(main, /request\.command == "tend_session_review_decide"/);
	assert.match(main, /request\.command == "tend_session_terminal_attach"/);
	assert.match(main, /request\.command == "tend_session_terminal_write"/);
	assert.match(main, /request\.command == "tend_session_terminal_resize"/);
	assert.match(main, /request\.command == "tend_session_terminal_close"/);
	assert.match(main, /TEND_TERMINAL_OUTPUT|tend_terminal/);
	assert.doesNotMatch(main, /tend-command-cli|dispatch_with_node/);
	assert.doesNotMatch(main, /habitat|sidecar|EngineProcessState|t3code/);
});

test("legacy static renderer is quarantined outside runtime paths", () => {
	assert.equal(existsSync("app"), false, "tend/app must not exist as a runnable renderer path");
	assert.equal(existsSync("reference/static-renderer/index.html"), true);
	assert.equal(existsSync("reference/static-renderer/main.js"), true);

	const html = readFileSync("reference/static-renderer/index.html", "utf8");
	const js = readFileSync("reference/static-renderer/main.js", "utf8");
	assert.match(html, /<main class="board-shell"/);
	assert.match(js, /invokeTend/);

	const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
	const serve = readFileSync("src-tauri/src/tend_serve.rs", "utf8");
	assert.equal(config.build.frontendDist, "../dist/renderer");
	assert.match(serve, /resolve_renderer_dir/);
	assert.doesNotMatch(serve, /TEND_APP_DIR|join\("app"\)/);
});

test("command CLI remains a parity harness for the tend IPC envelope", () => {
	const stateDir = makeStateFixture();
	const result = spawnSync(process.execPath, ["packages/core/src/tend-command-cli.mjs", "tend_board_get"], {
		input: JSON.stringify({ stateDir }),
		encoding: "utf8",
	});
	assert.equal(result.status, 0, result.stderr);
	const response = JSON.parse(result.stdout);
	assert.equal(response.ok, true);
	assert.equal(response.data.summary.sessions, 1);

	const unknown = spawnSync(process.execPath, ["packages/core/src/tend-command-cli.mjs", "terrarium_habitat_run"], {
		input: "{}",
		encoding: "utf8",
	});
	assert.equal(unknown.status, 1);
	assert.equal(JSON.parse(unknown.stdout).code, "UNKNOWN_COMMAND");
});

function makeStateFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-tauri-state-"));
	mkdirSync(path.join(root, "contexts"), { recursive: true });
	mkdirSync(path.join(root, "sessions"), { recursive: true });
	writeJson(path.join(root, "contexts", "working.json"), {
		kind: "context",
		id: "working",
		name: "Working Context",
	});
	writeJson(path.join(root, "sessions", "work-1.json"), {
		id: "work-1",
		contextId: "working",
		status: "running",
		piSessionFile: "/tmp/work-1.json",
		updatedAt: "2026-06-16T00:00:00.000Z",
	});
	return root;
}

function writeJson(file, value) {
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
