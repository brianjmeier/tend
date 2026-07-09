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

test("React keeps remote provisioning command tombstoned until the setup flow is ported", () => {
	const app = repoFile("react-app/src/App.tsx");
	const modalState = repoFile("react-app/src/state/modalState.js");
	const parity = repoFile("src/parity.test.mjs");

	assert.match(app, /AddRemoteModal/);
	assert.match(app, /remote-manual-target/);
	assert.match(app, /modal-primary-action" disabled/);
	assert.match(modalState, /add-remote/);
	assert.doesNotMatch(`${app}\n${modalState}`, /tend_provision_remote|PROVISION_COMMAND/);
	assert.match(parity, /tend_provision_remote:\s*REACT_MIGRATION_TOMBSTONE/);
});

test("provisioning is NOT in the local-only allowlist, so it carries the transport", () => {
	const client = repoFile("packages/core/src/client.mjs");
	// The command must be transport-stamped: it must NOT appear in the local-only
	// exclusion set, or it would run against the operator's own machine.
	const allowlist = client.slice(client.indexOf("LOCAL_ONLY_COMMANDS"));
	assert.doesNotMatch(allowlist.slice(0, allowlist.indexOf("]")), /tend_provision_remote/);
});

test("React opens add-remote from the profile dropdown without dispatching provisioning", () => {
	const app = repoFile("react-app/src/App.tsx");
	assert.match(app, /ProfileDropdown/);
	assert.match(app, /<Dialog open=\{addRemoteOpen\} onOpenChange=\{setAddRemoteOpen\}>[\s\S]*<DropdownMenu modal=\{false\}>[\s\S]*<ProfileDropdownContent[\s\S]*onAddRemote=\{\(\) => setAddRemoteOpen\(true\)\}/);
	assert.match(app, /<ModalDialogContent[\s\S]*heading="Add SSH connection"[\s\S]*id="add-remote"[\s\S]*onCloseAutoFocus=\{\(event\) => \{[\s\S]*event\.preventDefault\(\);[\s\S]*profileTriggerRef\.current\?\.focus\(\);[\s\S]*\}\}[\s\S]*>[\s\S]*<AddRemoteModal addRemote=\{addRemote\} onDone=\{\(\) => setAddRemoteOpen\(false\)\} \/>/);
	assert.doesNotMatch(app, /<DialogTrigger asChild key=\{item\.id\}>\s*<DropdownMenuItem className="dropdown-action-row">/);
	assert.match(app, /<DropdownMenuItem[\s\S]{0,120}className="dropdown-action-row"[\s\S]{0,120}onSelect=\{onAddRemote\}/);
	assert.doesNotMatch(app, /<DropdownMenuItem[\s\S]{0,160}className="dropdown-action-row"[\s\S]{0,160}event\.preventDefault\(\)/);
	assert.doesNotMatch(app, /openModal\("add-remote"/);
	assert.doesNotMatch(app, /returnFocusId|returnFocusRef|document\.getElementById/);
	assert.doesNotMatch(app, /tend_provision_remote|PROVISION_COMMAND/);
});
