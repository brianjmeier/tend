// tend-models.mjs
//
// `tend_models` — list the models the local `pi` knows about. Port of
// src-tauri/src/tend_models.rs. We shell out to `pi --list-models` and parse
// its whitespace-aligned table into `{ id, provider, model }` rows.
//
// This is intentionally LOCAL, not transport-routed: the picker offers your own
// pi's known models. The remote guard lives in the contract handler.

import { spawnSync } from "node:child_process";

class ModelsError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "ModelsError";
		this.code = code;
	}
}

/**
 * Backend command entrypoint. Runs `pi --list-models` and returns
 * `{ models: [{ id: "provider/model", provider, model }, ...] }`.
 * Port of Rust `list_models`. `env` is injectable for tests (the `pi` binary is
 * chosen from `PI_TEND_PI`, defaulting to "pi").
 */
export function listModels(_request = {}, env = process.env) {
	const rawPi = typeof env?.PI_TEND_PI === "string" ? env.PI_TEND_PI : "pi";
	const pi = rawPi.trim();
	validateExecutable(pi);

	const result = spawnSync(pi, ["--list-models"], { encoding: "utf8", env });
	if (result.error) {
		throw new ModelsError("MODELS_LIST_FAILED", `could not run \`${pi} --list-models\`: ${result.error.message}`);
	}
	const stdout = typeof result.stdout === "string" ? result.stdout : "";
	const stderr = typeof result.stderr === "string" ? result.stderr : "";
	if (result.status !== 0) {
		const detail = firstNonEmpty([stderr, stdout]) ?? "`pi --list-models` failed";
		throw new ModelsError("MODELS_LIST_FAILED", detail);
	}

	// pi prints the model table to STDERR (stdout stays empty), so parse both
	// streams to stay robust across pi versions.
	const combined = `${stdout}${stderr}`;
	return { models: parseModelsTable(combined) };
}

/**
 * Parse pi's whitespace-aligned model table. The first two columns are
 * `provider` and `model`; later columns are ignored. Header row and blank lines
 * are skipped. Port of Rust `parse_models_table`.
 */
export function parseModelsTable(text) {
	const models = [];
	for (const line of text.split("\n")) {
		const columns = line.split(/\s+/).filter((column) => column.length > 0);
		const provider = columns[0];
		const model = columns[1];
		if (provider === undefined || model === undefined) {
			continue;
		}
		if (provider === "provider" && model === "model") {
			continue;
		}
		models.push({ id: `${provider}/${model}`, provider, model });
	}
	return models;
}

/**
 * Minimal guard: reject a pi command with path separators or shell
 * metacharacters. Port of Rust `validate_executable`.
 */
export function validateExecutable(value) {
	const unsafe = "\"'$`;|&<>";
	if (
		value.length === 0 ||
		value.includes("/") ||
		value.includes("\\") ||
		[...value].some((c) => /\s/.test(c) || unsafe.includes(c))
	) {
		throw new ModelsError("INVALID_PI_COMMAND", `refusing to run an unsafe pi command: ${JSON.stringify(value)}`);
	}
}

function firstNonEmpty(candidates) {
	for (const candidate of candidates) {
		if (typeof candidate === "string" && candidate.trim()) {
			return candidate.trim();
		}
	}
	return null;
}
