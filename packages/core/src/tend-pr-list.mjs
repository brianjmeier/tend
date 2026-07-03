// tend-pr-list.mjs
//
// `tend_list_prs` — list open pull requests for a context's repo via the
// installed `gh` CLI. Port of src-tauri/src/tend_pr.rs (LOCAL leg only).
//
// The reviewers context's "+ New session" picker calls this to choose a PR; the
// chosen PR's headRefName becomes the session branch.
//
// The LOCAL leg runs `gh pr list ...` (with the process cwd set to the context
// repo dir, since gh has no `-C` flag). The REMOTE (SSH) leg stays native and is
// guarded in the contract handler before it ever reaches this module — so only
// the local command builder and runner are ported here.

import { spawnSync } from "node:child_process";

const DEFAULT_GH_COMMAND = "gh";
const PR_LIST_LIMIT = "50";

class PrsError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "PrsError";
		this.code = code;
	}
}

export function listContextPrs(request = {}, env = process.env) {
	const spec = listPrsCommand(request, env);
	return listContextPrsWithRunner(spec, processRunner);
}

/**
 * Run the local `gh pr list` command and normalize its JSON. Port of Rust
 * `list_context_prs_with_runner`. `runner` returns { success, stdout, stderr }
 * or throws a message string on spawn failure.
 */
export function listContextPrsWithRunner(spec, runner) {
	let output;
	try {
		output = runner(spec);
	} catch (message) {
		throw new PrsError("LIST_PRS_FAILED", firstNonEmpty([String(message)]) ?? "could not list pull requests");
	}
	if (!output.success) {
		throw new PrsError("LIST_PRS_FAILED", firstNonEmpty([output.stderr, output.stdout]) ?? "gh pr list failed");
	}
	let parsed;
	try {
		parsed = JSON.parse(output.stdout);
	} catch (error) {
		throw new PrsError("INVALID_LIST_PRS", `gh pr list JSON was invalid: ${error?.message ?? error}`);
	}
	if (!Array.isArray(parsed)) {
		throw new PrsError("INVALID_LIST_PRS", "gh pr list JSON must be an array");
	}
	return { prs: parsed.map(normalizePr) };
}

/**
 * Flatten one `gh` PR row into the wire shape. Port of Rust `normalize_pr`.
 */
function normalizePr(row) {
	const author = typeof row?.author?.login === "string" ? row.author.login : "";
	return {
		number: Number.isInteger(row?.number) ? row.number : 0,
		title: typeof row?.title === "string" ? row.title : "",
		headRefName: typeof row?.headRefName === "string" ? row.headRefName : "",
		author,
		isDraft: typeof row?.isDraft === "boolean" ? row.isDraft : false,
	};
}

/**
 * Build the LOCAL `gh pr list` command spec. Port of Rust `list_prs_command`'s
 * local branch: gh resolves the repo from its WORKING DIRECTORY (no `-C` flag),
 * so the repo dir is the process cwd. Returns { command, args, cwd, env }.
 */
export function listPrsCommand(request = {}, env = process.env) {
	const ghArgs = ["pr", "list", "--json", "number,title,headRefName,author,isDraft", "--limit", PR_LIST_LIMIT];
	const cwd = plainPathArg(request?.cwd, "cwd");
	const rawGh = typeof env?.PI_TEND_GH_COMMAND === "string" ? env.PI_TEND_GH_COMMAND : DEFAULT_GH_COMMAND;
	const gh = rawGh.trim();

	return {
		command: gh,
		args: ghArgs,
		cwd: cwd ?? undefined,
		baseEnv: env,
	};
}

/**
 * A path argument that must not be flag-shaped or contain newlines. Returns null
 * when missing/blank (Rust returns None). Port of Rust `plain_path_arg`.
 */
function plainPathArg(value, field) {
	const raw = typeof value === "string" ? value.trim() : "";
	if (!raw) return null;
	if (raw.startsWith("-") || raw.includes("\n") || raw.includes("\r")) {
		throw new PrsError("INVALID_REQUEST", `${field} must be a plain path`);
	}
	return raw;
}

function processRunner(spec) {
	const result = spawnSync(spec.command, spec.args, {
		encoding: "utf8",
		cwd: spec.cwd ?? undefined,
		env: spec.baseEnv ?? process.env,
	});
	if (result.error) {
		throw `Could not run gh command: ${result.error.message}`;
	}
	return {
		success: result.status === 0,
		stdout: typeof result.stdout === "string" ? result.stdout : "",
		stderr: typeof result.stderr === "string" ? result.stderr : "",
	};
}

function firstNonEmpty(candidates) {
	for (const candidate of candidates) {
		if (typeof candidate === "string" && candidate.trim()) {
			return candidate.trim();
		}
	}
	return null;
}
