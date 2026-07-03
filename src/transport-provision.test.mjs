import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
	formatMigrationLine,
	formatProvisionFailure,
	formatProvisionProgress,
	formatProvisionSummary,
	PROVISION_COMMAND,
} from "../packages/core/src/provision-remote.js";

const repoFile = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

// Stage C — the explicit "Set up remote" action. These lock the pure
// presentation contract (progress / summary / failure copy) and the wiring
// invariants that keep provisioning on the SAME transport the board uses (no
// parallel ssh path), triggered ONLY by the menu action (never automatically).

test("the command name matches the native tend_provision_remote command", () => {
	assert.equal(PROVISION_COMMAND, "tend_provision_remote");
});

test("formatProvisionProgress names the host, falling back to 'remote'", () => {
	assert.equal(formatProvisionProgress("Devbox (dev)"), "Setting up Devbox (dev)…");
	assert.equal(formatProvisionProgress("   "), "Setting up remote…");
	assert.equal(formatProvisionProgress(undefined), "Setting up remote…");
});

test("formatProvisionSummary reports files, migration counts, and node version", () => {
	const summary = formatProvisionSummary(
		{
			nodeVersion: "v22.3.0",
			filesWritten: ["~/.local/bin/tend", "~/.local/bin/tend-runtime.mjs", "~/.pi/agent/contexts/define.mjs"],
			migrated: { migrated: true, dirs: 4, records: 6 },
			boardOk: true,
		},
		"Devbox (dev)",
	);
	assert.equal(summary.headline, "Devbox (dev) is set up.");
	assert.ok(summary.lines.some((line) => line === "Installed 3 files to the remote."));
	assert.ok(summary.lines.some((line) => line === "Migrated islands state (4 folders, 6 records)."));
	assert.ok(summary.lines.some((line) => line === "Remote Node v22.3.0."));
});

test("formatProvisionSummary tolerates missing/partial fields", () => {
	const summary = formatProvisionSummary({}, "");
	assert.equal(summary.headline, "the remote is set up.");
	// No files/version lines, but always a migration line.
	assert.deepEqual(summary.lines, ["No existing islands state to migrate."]);
});

test("formatProvisionSummary singularizes a single file", () => {
	const summary = formatProvisionSummary(
		{ filesWritten: ["~/.local/bin/tend"], migrated: null },
		"dev",
	);
	assert.ok(summary.lines.some((line) => line === "Installed 1 file to the remote."));
});

test("formatMigrationLine covers migrated / skipped / no-islands-home", () => {
	assert.equal(formatMigrationLine({ migrated: true, dirs: 4, records: 6 }), "Migrated islands state (4 folders, 6 records).");
	assert.equal(formatMigrationLine({ migrated: true }), "Migrated existing islands state.");
	assert.equal(formatMigrationLine({ migrated: false, reason: "no-islands-home" }), "No existing islands state to migrate.");
	assert.equal(formatMigrationLine(null), "No existing islands state to migrate.");
	assert.equal(formatMigrationLine({ migrated: false, reason: "same-dir" }), "No islands state migrated (same-dir).");
});

test("formatProvisionFailure names the host and classifies node/ssh codes", () => {
	const nodeFail = formatProvisionFailure(
		{ ok: false, code: "REMOTE_NODE_TOO_OLD", message: "Remote Node is v18.0.0 but tend requires Node >= 22." },
		"Devbox (dev)",
	);
	assert.match(nodeFail.headline, /Node is too old or missing/);
	assert.equal(nodeFail.code, "REMOTE_NODE_TOO_OLD");
	assert.match(nodeFail.detail, /requires Node >= 22/);

	const sshFail = formatProvisionFailure({ ok: false, code: "SSH_AUTH_FAILED", message: "auth" }, "dev");
	assert.match(sshFail.headline, /SSH connection failed/);

	const generic = formatProvisionFailure({ ok: false, code: "REMOTE_WRITE_FAILED", message: "no space" }, "dev");
	assert.equal(generic.headline, "Couldn’t set up dev.");
	assert.equal(generic.code, "REMOTE_WRITE_FAILED");
	assert.equal(generic.detail, "no space");
});

test("the renderer dispatches provisioning through the ONE invokeTend choke point (same transport as the board)", () => {
	const main = repoFile("app/main.js");
	// Set up remote calls the native command via invokeTend (which stamps the
	// active profile's ssh target), NOT a bespoke ssh path.
	assert.match(main, /invokeTend\(PROVISION_COMMAND/);
	// It reloads the board on success and reuses the existing notice UI on failure.
	assert.match(main, /showBoardError\(failure\.headline/);
	assert.match(main, /await loadBoard\(token\)/);
});

test("provisioning is NOT in the local-only allowlist, so it carries the transport", () => {
	const client = repoFile("packages/core/src/client.mjs");
	// The command must be transport-stamped: it must NOT appear in the local-only
	// exclusion set, or it would run against the operator's own machine.
	const allowlist = client.slice(client.indexOf("LOCAL_ONLY_COMMANDS"));
	assert.doesNotMatch(allowlist.slice(0, allowlist.indexOf("]")), /tend_provision_remote/);
});

test("the 'Set up remote' action is contextual (only rendered for a remote profile)", () => {
	const main = repoFile("app/main.js");
	// The action is pushed inside the isRemoteProfile branch of renderProfileSelector,
	// so it never appears for the Local profile.
	assert.match(main, /isRemoteProfile\(activeProfile\)\)\s*\{\s*\n\s*actions\.push\(\{ label: "Set up remote"/);
});
