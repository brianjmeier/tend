// app/provision-remote.js
// DOM-free presentation contract for the explicit "Set up remote" action.
//
// "Set up remote" pushes the embedded `tend` CLI onto a remote profile's SSH
// devbox and migrates any old `~/.pi/islands` state — it is the frontend face of
// the `tend_provision_remote` native command (src-tauri/src/tend_provision.rs).
// The command runs over the SAME transport the board uses: the renderer issues it
// through the one `invokeTend` choke point (app/tend-client.js), which stamps the
// active profile's ssh target/options onto the request, so provisioning reuses the
// profile's auth/host/user instead of opening a parallel ssh path.
//
// This module holds ONLY the pure string-building for progress + result + failure
// so the presentation is unit-testable under node without a DOM, mirroring
// app/transport-profile.js. main.js owns the actual overlay/notice rendering and
// the board reload; it calls these to build the copy.

/** Native command name the renderer dispatches for provisioning. */
export const PROVISION_COMMAND = "tend_provision_remote";

// The trimmed profile label, or `fallback` when it is missing/blank. The fallback
// varies by sentence ("remote" vs "the remote") so each caller passes its own.
function remoteLabel(profileText, fallback) {
	return typeof profileText === "string" && profileText.trim() ? profileText.trim() : fallback;
}

/** Progress line shown while provisioning runs, e.g. "Setting up Devbox (dev)…". */
export function formatProvisionProgress(profileText) {
	return `Setting up ${remoteLabel(profileText, "remote")}…`;
}

/**
 * Build the human summary of a successful provision from the native result data
 * (`{ nodeVersion, filesWritten, migrated, boardOk }`). Returns a headline plus an
 * ordered list of detail lines (files written, migration counts, node version) the
 * caller renders however it likes. Tolerates missing/partial fields.
 */
export function formatProvisionSummary(data, profileText) {
	const label = remoteLabel(profileText, "the remote");
	const headline = `${label} is set up.`;
	const lines = [];

	const files = Array.isArray(data?.filesWritten) ? data.filesWritten : [];
	if (files.length) {
		lines.push(`Installed ${files.length} file${files.length === 1 ? "" : "s"} to the remote.`);
	}

	lines.push(formatMigrationLine(data?.migrated));

	const nodeVersion = typeof data?.nodeVersion === "string" ? data.nodeVersion.trim() : "";
	if (nodeVersion) lines.push(`Remote Node ${nodeVersion}.`);

	return { headline, lines };
}

/**
 * Describe the migration portion of a provision result. The native side returns
 * the `tend migrate --json` summary (`{ migrated, dirs, records, reason? }`) or
 * `null` when migration was skipped/unparsable.
 */
export function formatMigrationLine(migrated) {
	if (!migrated || typeof migrated !== "object") return "No existing islands state to migrate.";
	if (migrated.migrated === true) {
		const dirs = Number.isFinite(migrated.dirs) ? migrated.dirs : undefined;
		const records = Number.isFinite(migrated.records) ? migrated.records : undefined;
		if (dirs !== undefined || records !== undefined) {
			const parts = [];
			if (dirs !== undefined) parts.push(`${dirs} folder${dirs === 1 ? "" : "s"}`);
			if (records !== undefined) parts.push(`${records} record${records === 1 ? "" : "s"}`);
			return `Migrated islands state (${parts.join(", ")}).`;
		}
		return "Migrated existing islands state.";
	}
	// migrated === false (or absent): nothing to migrate. Surface a reason if given.
	if (migrated.reason === "no-islands-home") return "No existing islands state to migrate.";
	if (typeof migrated.reason === "string" && migrated.reason) {
		return `No islands state migrated (${migrated.reason}).`;
	}
	return "No existing islands state to migrate.";
}

/**
 * Map a failed provision IpcResult (`{ ok:false, code, message }`) into the
 * board-error fields main.js already renders (headline / code chip / detail). The
 * headline names the host; the well-known codes (node too old/missing, ssh/auth,
 * transport) get a plain-language lead-in so the failure is scannable.
 */
export function formatProvisionFailure(result, profileText) {
	const label = remoteLabel(profileText, "the remote");
	const code = typeof result?.code === "string" ? result.code : "";
	const detail = typeof result?.message === "string" ? result.message : "";
	let headline = `Couldn’t set up ${label}.`;
	if (code === "REMOTE_NODE_TOO_OLD" || code === "REMOTE_NODE_MISSING" || code === "REMOTE_NODE_CHECK_FAILED") {
		headline = `Couldn’t set up ${label}: the remote’s Node is too old or missing.`;
	} else if (code === "SSH_CONNECT_FAILED" || code === "SSH_AUTH_FAILED" || code === "TRANSPORT_ERROR") {
		headline = `Couldn’t set up ${label}: SSH connection failed.`;
	}
	return { headline, code, detail };
}
