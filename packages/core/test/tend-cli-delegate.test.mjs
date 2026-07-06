// Ports the Rust argv-shape and output-parsing tests for the four
// `tend`-shelling commands (src-tauri/src/tend_workspace.rs #[cfg(test)]).
//
// Argv builders are asserted directly. The runner is exercised against a FAKE
// `tend` executable — a tiny node script written to a temp dir and selected via
// the PI_TEND_BOARD_COMMAND override — so no test touches the real tend CLI or
// ~/.pi. Every child process is bounded (spawnSync) and synchronous.

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
	closeContextSession,
	closeSessionArgv,
	monitorRuntimeArgv,
	resolveTendCommand,
	runMonitorRuntime,
	scaffoldArgv,
	scaffoldContext,
	startWorkingContextSession,
	workingSessionStartArgv,
} from "../src/tend-cli-delegate.mjs";

// ---------------------------------------------------------------------------
// Fake `tend` executable: a node script that echoes a scripted behavior driven
// by env vars the test sets, so one binary can model success/failure/JSON/text.
// ---------------------------------------------------------------------------

function writeFakeTend(script) {
	const dir = mkdtempSync(path.join(tmpdir(), "tend-fake-cli-"));
	const bin = path.join(dir, "fake-tend.mjs");
	writeFileSync(bin, `#!/usr/bin/env node\n${script}\n`);
	chmodSync(bin, 0o755);
	return bin;
}

// A fake that prints FAKE_STDOUT / FAKE_STDERR and exits with FAKE_EXIT, after
// echoing its argv on stderr so a test could inspect it if needed. Because
// PI_TEND_BOARD_COMMAND points at a `.mjs` (not executable on all platforms via
// shebang alone), we invoke it through `node` by making the override the node
// binary and passing the script as the first arg — simpler: just make the fake
// a shell-free node script and set the override to `node <script>` is not a
// single token, so instead we write an executable node script and rely on the
// shebang. On the CI floor (node >= 22, POSIX) the shebang runs.
function fakeEnv(bin, extra = {}) {
	return { ...process.env, PI_TEND_BOARD_COMMAND: bin, ...extra };
}

const EMIT = [
	"const out = process.env.FAKE_STDOUT ?? '';",
	"const err = process.env.FAKE_STDERR ?? '';",
	"if (out) process.stdout.write(out);",
	"if (err) process.stderr.write(err);",
	"process.exit(Number(process.env.FAKE_EXIT ?? '0'));",
].join("\n");

// ---------------------------------------------------------------------------
// resolveTendCommand
// ---------------------------------------------------------------------------

test("resolveTendCommand honors PI_TEND_BOARD_COMMAND override, else defaults to tend", () => {
	assert.equal(resolveTendCommand({}), "tend");
	assert.equal(resolveTendCommand({ PI_TEND_BOARD_COMMAND: "  " }), "tend");
	assert.equal(resolveTendCommand({ PI_TEND_BOARD_COMMAND: "  /opt/tend  " }), "/opt/tend");
});

// ---------------------------------------------------------------------------
// working_session_start argv (starts_working_session_by_delegating_to_tend_cli)
// ---------------------------------------------------------------------------

test("working session start builds the enter argv with safe options", () => {
	const spec = workingSessionStartArgv(
		{
			branch: "feature/contexts",
			prompt: "start here",
			model: "openai/gpt-5.5",
			thinking: "high",
			allowedTools: ["tend", "tool_code"],
			forceNew: true,
		},
		{},
	);
	assert.equal(spec.command, "tend");
	assert.deepEqual(spec.args, [
		"enter",
		"working",
		"feature/contexts",
		"--start",
		"--fresh",
		"--prompt",
		"start here",
		"--model",
		"openai/gpt-5.5",
		"--thinking",
		"high",
		"--tools",
		"tend,tool_code",
	]);
});

test("PR-input session derives branch from head ref; explicit branch still wins", () => {
	const derived = workingSessionStartArgv({ contextId: "reviewers", headRefName: "fix/rls" }, {});
	assert.deepEqual(derived.args, ["enter", "reviewers", "fix/rls", "--start"]);

	const explicit = workingSessionStartArgv(
		{ contextId: "reviewers", branch: "feature/x", headRefName: "fix/rls" },
		{},
	);
	assert.equal(explicit.args[2], "feature/x");
});

test("session name is threaded as --name; absent name omits the flag", () => {
	const named = workingSessionStartArgv({ contextId: "working", branch: "main", name: "rls-policy-review" }, {});
	assert.deepEqual(named.args, ["enter", "working", "main", "--start", "--name", "rls-policy-review"]);

	const without = workingSessionStartArgv({ contextId: "working", branch: "main" }, {});
	assert.ok(!without.args.includes("--name"));
});

test("working session start threads permissions allow/deny as CSV flags", () => {
	const spec = workingSessionStartArgv(
		{
			contextId: "working",
			branch: "main",
			permissions: { allow: ["Bash(git*)", "Read"], deny: ["Write"] },
		},
		{},
	);
	const allowIdx = spec.args.indexOf("--allow");
	const denyIdx = spec.args.indexOf("--deny");
	assert.ok(allowIdx !== -1 && spec.args[allowIdx + 1] === "Bash(git*),Read");
	assert.ok(denyIdx !== -1 && spec.args[denyIdx + 1] === "Write");
});

test("working session start rejects a flag-like --prompt value", () => {
	assert.throws(() => workingSessionStartArgv({ contextId: "working", branch: "main", prompt: "--force" }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
});

test("working session start rejects a traversal branch", () => {
	assert.throws(() => workingSessionStartArgv({ branch: "../main" }, {}), (error) => {
		assert.equal(error.code, "INVALID_BRANCH");
		return true;
	});
});

test("working session start local env carries PI_TEND_HOME only when stateDir given", () => {
	assert.deepEqual(workingSessionStartArgv({ branch: "main", stateDir: "/tmp/state" }, {}).env, [
		["PI_TEND_HOME", "/tmp/state"],
	]);
	assert.deepEqual(workingSessionStartArgv({ branch: "main" }, {}).env, []);
});

// ---------------------------------------------------------------------------
// scaffold argv (scaffolds_a_new_context_by_delegating_to_tend_cli, etc.)
// ---------------------------------------------------------------------------

test("scaffold builds the scaffold argv with policy flag", () => {
	const spec = scaffoldArgv(
		{
			id: "nightly-deploy",
			name: "Nightly Deploy",
			description: "Ship main every night",
			sessionStartPolicy: "automatic",
		},
		{},
	);
	assert.equal(spec.command, "tend");
	assert.deepEqual(spec.args, [
		"scaffold",
		"nightly-deploy",
		"--name",
		"Nightly Deploy",
		"--description",
		"Ship main every night",
		"--automatic",
	]);
});

test("scaffold requires a storage-safe id", () => {
	assert.throws(() => scaffoldArgv({ name: "No Id" }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
});

test("scaffold rejects flag-like --name values", () => {
	assert.throws(() => scaffoldArgv({ id: "x", name: "--force" }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
});

test("scaffold maps manual policy and force flag", () => {
	const spec = scaffoldArgv({ id: "x", sessionStartPolicy: "manual", force: true }, {});
	assert.deepEqual(spec.args, ["scaffold", "x", "--manual", "--force"]);
});

// ---------------------------------------------------------------------------
// monitor runtime argv (move_and_monitor_runtime_commands_delegate...)
// ---------------------------------------------------------------------------

test("monitor start builds argv with interval; dispatch adds deliver/force", () => {
	const start = monitorRuntimeArgv(
		{ action: "start", id: "review-monitor", intervalMs: 120000, stateDir: "/tmp/pi-contexts-state" },
		{},
	);
	assert.deepEqual(start.args, ["monitor", "start", "review-monitor", "--interval-ms", "120000"]);
	assert.deepEqual(start.env, [["PI_TEND_HOME", "/tmp/pi-contexts-state"]]);

	const dispatch = monitorRuntimeArgv(
		{ action: "dispatch", monitorId: "review-monitor", deliver: true, force: true },
		{},
	);
	assert.deepEqual(dispatch.args, ["monitor", "dispatch", "review-monitor", "--deliver", "--force"]);

	const status = monitorRuntimeArgv({ action: "status" }, {});
	assert.deepEqual(status.args, ["monitor", "status"]);
});

test("monitor status carries an optional monitor id when given", () => {
	const status = monitorRuntimeArgv({ action: "status", monitorId: "review-monitor" }, {});
	assert.deepEqual(status.args, ["monitor", "status", "review-monitor"]);
});

test("monitor watch carries the replacement watch list; [] rides the none sentinel", () => {
	const some = monitorRuntimeArgv({ action: "watch", monitorId: "babysit-prs-github-prs", watchedPrs: [2531, 2500] }, {});
	assert.deepEqual(some.args, ["monitor", "watch", "babysit-prs-github-prs", "--watched-prs", "2531,2500"]);
	const none = monitorRuntimeArgv({ action: "watch", monitorId: "babysit-prs-github-prs", watchedPrs: [] }, {});
	assert.deepEqual(none.args, ["monitor", "watch", "babysit-prs-github-prs", "--watched-prs", "none"]);
	assert.throws(() => monitorRuntimeArgv({ action: "watch", monitorId: "m" }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
	assert.throws(() => monitorRuntimeArgv({ action: "watch", watchedPrs: [1] }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
});

test("monitor rejects unknown action and missing id for non-status actions", () => {
	assert.throws(() => monitorRuntimeArgv({ action: "delete" }, {}), (error) => {
		assert.equal(error.code, "INVALID_MONITOR_ACTION");
		return true;
	});
	assert.throws(() => monitorRuntimeArgv({ action: "tick" }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
});

// ---------------------------------------------------------------------------
// close argv (close_command_stops_or_archives_a_session_via_the_tend_cli)
// ---------------------------------------------------------------------------

test("close builds close/archive argv and env; rejects missing/unsafe id", () => {
	const closed = closeSessionArgv({ sessionId: "babysit-pr-2721", stateDir: "/tmp/pi-contexts-state" }, {});
	assert.equal(closed.command, "tend");
	assert.deepEqual(closed.args, ["close", "babysit-pr-2721"]);
	assert.deepEqual(closed.env, [["PI_TEND_HOME", "/tmp/pi-contexts-state"]]);

	const archived = closeSessionArgv({ sessionId: "babysit-pr-2603", archive: true }, {});
	assert.deepEqual(archived.args, ["archive", "babysit-pr-2603"]);
	assert.deepEqual(archived.env, []);

	assert.throws(() => closeSessionArgv({ archive: true }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
	assert.throws(() => closeSessionArgv({ sessionId: "--force" }, {}), (error) => {
		assert.equal(error.code, "INVALID_REQUEST");
		return true;
	});
});

// ---------------------------------------------------------------------------
// runner behavior against the fake executable
// ---------------------------------------------------------------------------

test("close returns parsed JSON on success", () => {
	const bin = writeFakeTend(EMIT);
	const result = closeContextSession(
		{ sessionId: "s-1" },
		fakeEnv(bin, { FAKE_STDOUT: JSON.stringify({ closed: true, id: "s-1" }) }),
	);
	assert.deepEqual(result, { closed: true, id: "s-1" });
});

test("close returns {} on empty stdout", () => {
	const bin = writeFakeTend(EMIT);
	const result = closeContextSession({ sessionId: "s-1" }, fakeEnv(bin, { FAKE_STDOUT: "  \n" }));
	assert.deepEqual(result, {});
});

test("run_tend_json_command surfaces the command code with stderr precedence on failure", () => {
	const bin = writeFakeTend(EMIT);
	assert.throws(
		() =>
			runMonitorRuntime(
				{ action: "stop", id: "m-1" },
				fakeEnv(bin, { FAKE_EXIT: "1", FAKE_STDERR: "boom on stderr", FAKE_STDOUT: "ignored stdout" }),
			),
		(error) => {
			assert.equal(error.code, "MONITOR_RUNTIME_FAILED");
			assert.equal(error.message, "boom on stderr");
			return true;
		},
	);
});

test("run_tend_json_command falls back to stdout when stderr empty, then to fallback", () => {
	const bin = writeFakeTend(EMIT);
	assert.throws(
		() => runMonitorRuntime({ action: "stop", id: "m-1" }, fakeEnv(bin, { FAKE_EXIT: "2", FAKE_STDOUT: "stdout detail" })),
		(error) => {
			assert.equal(error.message, "stdout detail");
			return true;
		},
	);
	assert.throws(
		() => runMonitorRuntime({ action: "stop", id: "m-1" }, fakeEnv(bin, { FAKE_EXIT: "2" })),
		(error) => {
			assert.equal(error.code, "MONITOR_RUNTIME_FAILED");
			assert.equal(error.message, "monitor runtime action failed");
			return true;
		},
	);
});

test("scaffold passes JSON through, and returns {output} for non-JSON stdout", () => {
	const bin = writeFakeTend(EMIT);
	const json = scaffoldContext(
		{ id: "nightly-deploy" },
		fakeEnv(bin, { FAKE_STDOUT: JSON.stringify({ id: "nightly-deploy", file: "/x/nightly-deploy.mjs" }) }),
	);
	assert.equal(json.id, "nightly-deploy");
	assert.equal(json.file, "/x/nightly-deploy.mjs");

	const text = scaffoldContext({ id: "x" }, fakeEnv(bin, { FAKE_STDOUT: "created context x\n" }));
	assert.deepEqual(text, { output: "created context x" });
});

test("scaffold failure surfaces SCAFFOLD_FAILED", () => {
	const bin = writeFakeTend(EMIT);
	assert.throws(
		() => scaffoldContext({ id: "x" }, fakeEnv(bin, { FAKE_EXIT: "1", FAKE_STDERR: "id already exists" })),
		(error) => {
			assert.equal(error.code, "SCAFFOLD_FAILED");
			assert.equal(error.message, "id already exists");
			return true;
		},
	);
});

// ---------------------------------------------------------------------------
// working session start post-parse validation (start_rejects_invalid_cli_results)
// ---------------------------------------------------------------------------

test("working session start returns the parsed record on a valid session", () => {
	const bin = writeFakeTend(EMIT);
	const parsed = startWorkingContextSession(
		{ branch: "main" },
		fakeEnv(bin, {
			FAKE_STDOUT: JSON.stringify({
				session: { id: "working-manual", contextId: "working", status: "running" },
				reused: false,
			}),
		}),
	);
	assert.equal(parsed.session.id, "working-manual");
});

test("working session start rejects JSON missing a session", () => {
	const bin = writeFakeTend(EMIT);
	assert.throws(
		() => startWorkingContextSession({ branch: "main" }, fakeEnv(bin, { FAKE_STDOUT: "{}" })),
		(error) => {
			assert.equal(error.code, "INVALID_WORKING_SESSION_START");
			assert.equal(error.message, "tend enter JSON must include a session");
			return true;
		},
	);
});

test("working session start rejects a session record without id/contextId", () => {
	const bin = writeFakeTend(EMIT);
	assert.throws(
		() =>
			startWorkingContextSession(
				{ branch: "main" },
				fakeEnv(bin, { FAKE_STDOUT: JSON.stringify({ session: { id: "only-id" } }) }),
			),
		(error) => {
			assert.equal(error.code, "INVALID_WORKING_SESSION_START");
			assert.equal(error.message, "started session record is invalid");
			return true;
		},
	);
});

test("working session start rejects non-JSON stdout as invalid enter JSON", () => {
	const bin = writeFakeTend(EMIT);
	assert.throws(
		() => startWorkingContextSession({ branch: "main" }, fakeEnv(bin, { FAKE_STDOUT: "not json at all" })),
		(error) => {
			assert.equal(error.code, "INVALID_WORKING_SESSION_START");
			assert.ok(error.message.startsWith("tend enter JSON was invalid: "));
			return true;
		},
	);
});

test("working session start surfaces WORKING_SESSION_START_FAILED on non-zero exit", () => {
	const bin = writeFakeTend(EMIT);
	assert.throws(
		() => startWorkingContextSession({ branch: "main" }, fakeEnv(bin, { FAKE_EXIT: "1", FAKE_STDERR: "enter blew up" })),
		(error) => {
			assert.equal(error.code, "WORKING_SESSION_START_FAILED");
			assert.equal(error.message, "enter blew up");
			return true;
		},
	);
});

test("spawn failure surfaces the command code with the spawn message", () => {
	// A nonexistent binary -> spawnSync sets result.error (ENOENT).
	const missing = path.join(mkdtempSync(path.join(tmpdir(), "tend-missing-")), "does-not-exist");
	assert.throws(
		() => closeContextSession({ sessionId: "s-1" }, fakeEnv(missing)),
		(error) => {
			assert.equal(error.code, "SESSION_CLOSE_FAILED");
			assert.ok(error.message.startsWith("Could not run tend command: "));
			return true;
		},
	);
});
