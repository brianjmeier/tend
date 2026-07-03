// Ports the Rust #[cfg(test)] spec of src-tauri/src/tend_models.rs: the
// whitespace-table parser and the executable-safety guard.
//
// Like the Rust module, the full listModels spawn path is NOT exercised against
// a real/fake binary: validateExecutable rejects any command containing a path
// separator (which a temp-dir fake would have), so pi is only ever invoked as a
// bare name resolved from PATH. We therefore test the pure parser + guard (the
// behavioral spec) and the override-rejection guard, exactly as Rust does.

import assert from "node:assert/strict";
import test from "node:test";

import { listModels, parseModelsTable, validateExecutable } from "../src/tend-models.mjs";

test("parses provider/model rows and skips the header", () => {
	const table = [
		"provider      model                       context  max-out  thinking  images",
		"anthropic     claude-sonnet-4-6           1M       64K      yes       yes",
		"ollama        gemma4:latest               8.2K     4.1K     no        no",
		"openai        gpt-5.4                     272K     128K     yes       yes",
		"",
	].join("\n");
	const models = parseModelsTable(table);
	assert.deepEqual(
		models.map((m) => m.id),
		["anthropic/claude-sonnet-4-6", "ollama/gemma4:latest", "openai/gpt-5.4"],
	);
	assert.equal(models[1].provider, "ollama");
	assert.equal(models[1].model, "gemma4:latest");
});

test("parseModelsTable skips blank lines and single-column rows", () => {
	const models = parseModelsTable(["", "   ", "loneword", "anthropic  claude"].join("\n"));
	assert.deepEqual(
		models.map((m) => m.id),
		["anthropic/claude"],
	);
});

test("rejects an unsafe pi command", () => {
	assert.doesNotThrow(() => validateExecutable("pi"));
	assert.throws(() => validateExecutable("/usr/local/bin/pi"), (e) => e.code === "INVALID_PI_COMMAND");
	assert.throws(() => validateExecutable("pi; rm"), (e) => e.code === "INVALID_PI_COMMAND");
	assert.throws(() => validateExecutable("pi rm"), (e) => e.code === "INVALID_PI_COMMAND");
	assert.throws(() => validateExecutable('pi"'), (e) => e.code === "INVALID_PI_COMMAND");
	assert.throws(() => validateExecutable(""), (e) => e.code === "INVALID_PI_COMMAND");
});

test("listModels rejects an unsafe PI_TEND_PI override before spawning", () => {
	assert.throws(
		() => listModels({}, { ...process.env, PI_TEND_PI: "pi; rm -rf /" }),
		(error) => {
			assert.equal(error.code, "INVALID_PI_COMMAND");
			return true;
		},
	);
	// A blank override trims to empty, which is likewise rejected (matches Rust's
	// `unwrap_or("pi")`-then-trim path where the empty string fails validation).
	assert.throws(
		() => listModels({}, { ...process.env, PI_TEND_PI: "   " }),
		(error) => {
			assert.equal(error.code, "INVALID_PI_COMMAND");
			return true;
		},
	);
});
