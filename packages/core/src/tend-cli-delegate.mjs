// tend-cli-delegate.mjs
//
// The LOCAL leg of the four `tend`-shelling commands, ported from
// src-tauri/src/tend_workspace.rs (core-package-plan M4b). Each command builds
// an argv for the installed `tend` CLI, runs it as a one-shot subprocess, and
// parses the JSON it prints — the same faithful delegation Rust does today for
// local requests. Remote (SSH) legs stay native and are guarded in the
// contract handlers before they ever reach this module.
//
// Rust source of truth: `working_session_start_command`, `scaffold_context_command`,
// `monitor_runtime_command`, `close_context_session_command`,
// `run_tend_json_command`, and `context_command_spec` (the local branch). Error
// codes and messages match Rust exactly — Rust is the live behavior.

import { spawnSync } from "node:child_process";

const DEFAULT_TEND_COMMAND = "tend";

/**
 * The `tend` binary to invoke for the local leg. Mirrors Rust's
 * `context_command_spec`: the `PI_TEND_BOARD_COMMAND` env override if set,
 * otherwise "tend", trimmed. (The remote `$HOME/.local/bin` fallback is a
 * PATH env inlined into the SSH argv — it belongs to the native remote leg,
 * not here.)
 */
export function resolveTendCommand(env = process.env) {
	const override = typeof env?.PI_TEND_BOARD_COMMAND === "string" ? env.PI_TEND_BOARD_COMMAND.trim() : "";
	return override || DEFAULT_TEND_COMMAND;
}

class DelegateError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "DelegateError";
		this.code = code;
	}
}

// ---------------------------------------------------------------------------
// Argument helpers — ports of Rust's optional_plain_arg / push_optional_arg /
// csv_array / normalize_branch. Same validation, same error codes/messages.
// ---------------------------------------------------------------------------

/**
 * A positional argument that must not be flag-shaped or contain newlines.
 * Returns null when the value is missing/blank/unsafe (Rust returns None).
 */
function optionalPlainArg(value) {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	if (trimmed.startsWith("-") || trimmed.includes("\n") || trimmed.includes("\r")) {
		return null;
	}
	return trimmed;
}

/** Push `flag value` when the field is a non-empty string; validate like Rust. */
function pushOptionalArg(args, flag, request, field) {
	const raw = request?.[field];
	if (typeof raw !== "string") return;
	const value = raw.trim();
	if (!value) return;
	if (value.includes("\n") || value.includes("\r")) {
		throw new DelegateError("INVALID_REQUEST", `${field} cannot contain newlines`);
	}
	if (value.startsWith("-")) {
		throw new DelegateError("INVALID_REQUEST", `${field} cannot start with '-'`);
	}
	args.push(flag, value);
}

/** Join a string array into a CSV, rejecting non-strings and comma/newline items. */
function csvArray(value, field) {
	if (value == null) return null;
	if (!Array.isArray(value)) {
		throw new DelegateError("INVALID_REQUEST", `${field} must be an array`);
	}
	const items = [];
	for (const entry of value) {
		const item = typeof entry === "string" ? entry.trim() : "";
		if (typeof entry !== "string" || !item) {
			throw new DelegateError("INVALID_REQUEST", `${field} entries must be strings`);
		}
		if (item.includes(",") || item.includes("\n") || item.includes("\r")) {
			throw new DelegateError("INVALID_REQUEST", `${field} entries cannot contain commas or newlines`);
		}
		items.push(item);
	}
	return items.length ? items.join(",") : null;
}

function hasParentTraversal(value) {
	// Mirrors tend_util::has_parent_traversal: any ".." path segment.
	return value.split(/[\\/]/).some((segment) => segment === "..");
}

function normalizeBranch(value) {
	const branch = typeof value === "string" && value.trim() ? value.trim() : "main";
	if (hasParentTraversal(branch)) {
		throw new DelegateError("INVALID_BRANCH", "Branch must not contain parent traversal");
	}
	return branch;
}

function stringField(value) {
	return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * The local env for the child: `PI_TEND_HOME` = trimmed `stateDir` when given
 * (Rust's `profile_home` on a `Profile::Local`), otherwise nothing.
 */
function localEnvEntries(request) {
	const stateDir = typeof request?.stateDir === "string" ? request.stateDir.trim() : "";
	return stateDir ? [["PI_TEND_HOME", stateDir]] : [];
}

// ---------------------------------------------------------------------------
// argv builders — one per command, mirroring each Rust `*_command`.
// Each returns { command, args, env } for the LOCAL leg.
// ---------------------------------------------------------------------------

export function workingSessionStartArgv(request = {}, env = process.env) {
	const contextId = optionalPlainArg(request.contextId) ?? "working";
	const branch = normalizeBranch(
		stringField(request.branch) ?? stringField(request.headRefName) ?? undefined,
	);
	const args = ["enter", contextId, branch, "--start"];
	if (request.forceNew === true) {
		args.push("--fresh");
	}
	pushOptionalArg(args, "--name", request, "name");
	pushOptionalArg(args, "--prompt", request, "prompt");
	pushOptionalArg(args, "--model", request, "model");
	pushOptionalArg(args, "--thinking", request, "thinking");
	pushOptionalArg(args, "--repo-url", request, "repoUrl");
	pushOptionalArg(args, "--cwd", request, "cwd");
	pushOptionalArg(args, "--refresh", request, "workspaceRefreshPolicy");
	const tools = csvArray(request.allowedTools, "allowedTools");
	if (tools) {
		args.push("--tools", tools);
	}
	const permissions = isPlainObject(request.permissions) ? request.permissions : null;
	if (permissions) {
		const allow = csvArray(permissions.allow, "permissions.allow");
		if (allow) {
			args.push("--allow", allow);
		}
		const deny = csvArray(permissions.deny, "permissions.deny");
		if (deny) {
			args.push("--deny", deny);
		}
	}
	return { command: resolveTendCommand(env), args, env: localEnvEntries(request), baseEnv: env };
}

export function scaffoldArgv(request = {}, env = process.env) {
	const contextId = optionalPlainArg(request.id);
	if (!contextId) {
		throw new DelegateError("INVALID_REQUEST", "a storage-safe context id is required");
	}
	const args = ["scaffold", contextId];
	pushOptionalArg(args, "--name", request, "name");
	pushOptionalArg(args, "--description", request, "description");
	pushOptionalArg(args, "--branch", request, "branch");
	pushOptionalArg(args, "--model", request, "model");
	pushOptionalArg(args, "--thinking", request, "thinking");
	// sessionStartPolicy maps to the CLI's --manual / --automatic flags.
	const policy = typeof request.sessionStartPolicy === "string" ? request.sessionStartPolicy.trim() : "";
	if (policy === "automatic") {
		args.push("--automatic");
	} else if (policy === "manual") {
		args.push("--manual");
	}
	if (request.force === true) {
		args.push("--force");
	}
	return { command: resolveTendCommand(env), args, env: localEnvEntries(request), baseEnv: env };
}

export function monitorRuntimeArgv(request = {}, env = process.env) {
	const requested = typeof request.action === "string" && request.action.trim() ? request.action.trim() : "status";
	if (!["status", "start", "stop", "tick", "dispatch", "watch"].includes(requested)) {
		throw new DelegateError("INVALID_MONITOR_ACTION", "monitor action must be status, start, stop, tick, dispatch, or watch");
	}
	const action = requested;
	const args = ["monitor", action];
	const monitorId = optionalPlainArg(
		stringField(request.monitorId) ?? stringField(request.id) ?? undefined,
	);
	if (action !== "status") {
		if (!monitorId) {
			throw new DelegateError("INVALID_REQUEST", "monitorId is required");
		}
		args.push(monitorId);
	} else if (monitorId) {
		args.push(monitorId);
	}
	if (action === "start") {
		const intervalMs = request.intervalMs;
		if (Number.isInteger(intervalMs) && intervalMs >= 0) {
			args.push("--interval-ms", String(intervalMs));
		}
	}
	if (action === "dispatch" && request.deliver === true) {
		args.push("--deliver");
	}
	if (action === "watch") {
		// Opt-in PR watching: the FULL replacement list of PR numbers. "none" is
		// the empty-list sentinel (an empty csv token would be dropped by the
		// slash tokenizer downstream).
		const watchedPrs = Array.isArray(request.watchedPrs)
			? request.watchedPrs.filter((pr) => Number.isInteger(pr) && pr > 0)
			: undefined;
		if (!watchedPrs) {
			throw new DelegateError("INVALID_REQUEST", "watch requires watchedPrs (an array of PR numbers; [] watches none)");
		}
		args.push("--watched-prs", watchedPrs.length ? watchedPrs.join(",") : "none");
	}
	if (request.force === true) {
		args.push("--force");
	}
	return { command: resolveTendCommand(env), args, env: localEnvEntries(request), baseEnv: env };
}

export function closeSessionArgv(request = {}, env = process.env) {
	const sessionId = optionalPlainArg(
		stringField(request.sessionId) ?? stringField(request.id) ?? undefined,
	);
	if (!sessionId) {
		throw new DelegateError("INVALID_REQUEST", "sessionId is required");
	}
	// `tend close` stops a live session; `tend archive` dismisses a terminal one.
	const action = request.archive === true ? "archive" : "close";
	return { command: resolveTendCommand(env), args: [action, sessionId], env: localEnvEntries(request), baseEnv: env };
}

// ---------------------------------------------------------------------------
// Runner — port of run_tend_json_command (local leg only). scaffold uses its
// own runner shape (scaffold_context_with_runner) which trims stdout before
// parse and never returns {} for empty output.
// ---------------------------------------------------------------------------

function firstNonEmpty(candidates) {
	for (const candidate of candidates) {
		if (typeof candidate === "string" && candidate.trim()) {
			return candidate.trim();
		}
	}
	return null;
}

function runChild(command, args, envEntries, baseEnv = process.env) {
	// Inherit the resolution env (process.env in production) and overlay the
	// spec's entries — Rust's `Command::envs` overlays on the inherited parent
	// env. In tests the base env is the fake env carrying PI_TEND_BOARD_COMMAND.
	const env = { ...baseEnv };
	for (const [key, value] of envEntries) {
		env[key] = value;
	}
	const result = spawnSync(command, args, { encoding: "utf8", env });
	if (result.error) {
		// Rust's spawn-failure path: the runner's Err(message) becomes the
		// command's `code` with a spawn message.
		return { spawnError: `Could not run tend command: ${result.error.message}` };
	}
	return {
		success: result.status === 0,
		stdout: typeof result.stdout === "string" ? result.stdout : "",
		stderr: typeof result.stderr === "string" ? result.stderr : "",
	};
}

/**
 * Run a one-shot `tend` command and parse its JSON stdout. Local port of
 * `run_tend_json_command`:
 *   - spawn failure  -> DelegateError(code, spawn message | fallback)
 *   - non-zero exit  -> DelegateError(code, first non-empty of [stderr, stdout] | fallback)
 *   - empty stdout   -> {}
 *   - non-JSON stdout-> { output: trimmed }
 *   - JSON stdout    -> parsed value
 */
export function runTendJsonCommand({ command, args, env = [], baseEnv }, { code, fallback }) {
	const output = runChild(command, args, env, baseEnv);
	if (output.spawnError) {
		throw new DelegateError(code, firstNonEmpty([output.spawnError]) ?? fallback);
	}
	if (!output.success) {
		throw new DelegateError(code, firstNonEmpty([output.stderr, output.stdout]) ?? fallback);
	}
	const trimmed = output.stdout.trim();
	if (!trimmed) {
		return {};
	}
	return parseJsonOrOutput(trimmed);
}

/**
 * scaffold's runner: like above, but non-JSON stdout falls back to
 * { output: trimmed } even though scaffold has no "empty stdout -> {}" branch
 * (an empty trim just parses to { output: "" } via the same fallback). Port of
 * `scaffold_context_with_runner`.
 */
export function runScaffoldCommand({ command, args, env = [], baseEnv }) {
	const output = runChild(command, args, env, baseEnv);
	if (output.spawnError) {
		throw new DelegateError("SCAFFOLD_FAILED", firstNonEmpty([output.spawnError]) ?? "could not scaffold context");
	}
	if (!output.success) {
		throw new DelegateError("SCAFFOLD_FAILED", firstNonEmpty([output.stderr, output.stdout]) ?? "context scaffold failed");
	}
	const trimmed = output.stdout.trim();
	return parseJsonOrOutput(trimmed);
}

function parseJsonOrOutput(trimmed) {
	try {
		return JSON.parse(trimmed);
	} catch {
		return { output: trimmed };
	}
}

// ---------------------------------------------------------------------------
// Command entry points — build argv, run, and (for working session start)
// validate the parsed record. These are what the contract handlers call for
// the local leg.
// ---------------------------------------------------------------------------

export function closeContextSession(request = {}, env = process.env) {
	const spec = closeSessionArgv(request, env);
	return runTendJsonCommand(spec, { code: "SESSION_CLOSE_FAILED", fallback: "context session close failed" });
}

export function runMonitorRuntime(request = {}, env = process.env) {
	const spec = monitorRuntimeArgv(request, env);
	return runTendJsonCommand(spec, { code: "MONITOR_RUNTIME_FAILED", fallback: "monitor runtime action failed" });
}

export function scaffoldContext(request = {}, env = process.env) {
	const spec = scaffoldArgv(request, env);
	return runScaffoldCommand(spec);
}

export function startWorkingContextSession(request = {}, env = process.env) {
	const spec = workingSessionStartArgv(request, env);
	const output = runChild(spec.command, spec.args, spec.env, spec.baseEnv);
	if (output.spawnError) {
		throw new DelegateError(
			"WORKING_SESSION_START_FAILED",
			firstNonEmpty([output.spawnError]) ?? "could not start working context session",
		);
	}
	if (!output.success) {
		throw new DelegateError(
			"WORKING_SESSION_START_FAILED",
			firstNonEmpty([output.stderr, output.stdout]) ?? "working context session start failed",
		);
	}
	let parsed;
	try {
		parsed = JSON.parse(output.stdout);
	} catch (error) {
		throw new DelegateError("INVALID_WORKING_SESSION_START", `tend enter JSON was invalid: ${error?.message ?? error}`);
	}
	const session = isPlainObject(parsed) ? parsed.session : undefined;
	if (session === undefined || session === null) {
		throw new DelegateError("INVALID_WORKING_SESSION_START", "tend enter JSON must include a session");
	}
	if (!stringField(isPlainObject(session) ? session.id : undefined) || !stringField(isPlainObject(session) ? session.contextId : undefined)) {
		throw new DelegateError("INVALID_WORKING_SESSION_START", "started session record is invalid");
	}
	return parsed;
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
