import assert from "node:assert/strict";
import test from "node:test";

import { createTendClient, LOCAL_ONLY_COMMANDS } from "../packages/core/src/client.mjs";

// The transport-bound IPC client is the single choke point (B7): transport
// stamping moved OFF the ~17 call sites and INTO invokeTend, so a forgotten
// site can't silently run locally under a remote profile. These tests lock the
// stamping contract:
//   - every command that was hand-stamped before is stamped now (flat + nested);
//   - the audited local-only commands (terminal write/resize, the local reads)
//     are NEVER stamped;
//   - the live profile/state-dir accessors are read per call (a profile switch
//     applies to the very next command).

// A client whose transport layer just records the (command, request) it was handed
// and returns ok, so we can assert exactly what shipped over the wire.
function recordingClient(profile, stateDir) {
	const sent = [];
	const client = createTendClient({
		getProfile: () => profile.current,
		getStateDir: () => stateDir.current,
		// No window on globalThis under node → rawInvoke takes the TAURI_UNAVAILABLE
		// branch, but it still receives the (already-stamped) request first, which is
		// what we capture by wrapping. We instead capture inside invokeTend by
		// reading the mutated request object after the call.
		scope: {},
	});
	return { client, sent };
}

const SSH_PROFILE = { kind: "ssh", target: "dev", remoteStateDir: "~/.pi/tend" };

test("invokeTend stamps the active ssh profile onto a normal command (flat + nested)", async () => {
	const profile = { current: SSH_PROFILE };
	const stateDir = { current: "/local/state" };
	const { client } = recordingClient(profile, stateDir);
	const request = { sessionId: "s1" };

	await client.invokeTend("tend_session_enter", request);

	// applyTransport mutates the request object in place before it ships.
	assert.equal(request.sshTarget, "dev");
	assert.deepEqual(request.transport, {
		kind: "ssh",
		target: "dev",
		remoteStateDir: "~/.pi/tend",
	});
	assert.equal(request.remoteStateDir, "~/.pi/tend");
	// The LOCAL stateDir never crosses the transport (the /Users-on-a-devbox
	// EACCES regression): remote requests carry remoteStateDir or nothing.
	assert.equal(Object.hasOwn(request, "stateDir"), false);
});

test("invokeTend on a local profile stamps only stateDir, never a transport", async () => {
	const profile = { current: { kind: "local" } };
	const stateDir = { current: "/home/me/.pi/tend" };
	const { client } = recordingClient(profile, stateDir);
	const request = { sessionId: "s1" };

	await client.invokeTend("tend_board_get", request);

	assert.equal(request.stateDir, "/home/me/.pi/tend");
	assert.equal(Object.hasOwn(request, "sshTarget"), false);
	assert.equal(Object.hasOwn(request, "transport"), false);
});

test("the local-only allowlist commands are NEVER stamped, even under a remote profile", async () => {
	const profile = { current: SSH_PROFILE };
	const stateDir = { current: "/local/state" };
	const { client } = recordingClient(profile, stateDir);

	for (const command of LOCAL_ONLY_COMMANDS) {
		const request = { sessionId: "s1" };
		await client.invokeTend(command, request);
		assert.deepEqual(
			request,
			{ sessionId: "s1" },
			`${command} must ship untouched (no sshTarget/transport/stateDir)`,
		);
	}
});

test("the allowlist matches the audited set exactly", () => {
	assert.deepEqual(
		[...LOCAL_ONLY_COMMANDS].sort(),
		[
			"tend_models",
			"tend_session_terminal_resize",
			"tend_session_terminal_write",
			"tend_ssh_hosts",
		],
	);
});

test("the profile/state accessors are read per call (a mid-flight switch applies)", async () => {
	const profile = { current: { kind: "local" } };
	const stateDir = { current: "/a" };
	const { client } = recordingClient(profile, stateDir);

	const first = { sessionId: "s1" };
	await client.invokeTend("tend_board_get", first);
	assert.equal(Object.hasOwn(first, "sshTarget"), false);

	// Switch the profile, then issue another command: the new profile applies.
	profile.current = SSH_PROFILE;
	stateDir.current = "/b";
	const second = { sessionId: "s2" };
	await client.invokeTend("tend_board_get", second);
	assert.equal(second.sshTarget, "dev");
	assert.equal(Object.hasOwn(second, "stateDir"), false, "the switched-to remote profile drops the local stateDir");
});

test("monitor runtime and session move commands are transport-stamped", async () => {
	const profile = { current: SSH_PROFILE };
	const stateDir = { current: "/local/state" };
	const { client } = recordingClient(profile, stateDir);

	for (const command of ["tend_monitor_runtime", "tend_session_move"]) {
		const request = {};
		await client.invokeTend(command, request);
		assert.equal(request.sshTarget, "dev", `${command} should run on the active profile`);
		assert.deepEqual(request.transport, {
			kind: "ssh",
			target: "dev",
			remoteStateDir: "~/.pi/tend",
		});
		assert.equal(request.remoteStateDir, "~/.pi/tend");
		assert.equal(Object.hasOwn(request, "stateDir"), false, `${command} must not carry the local stateDir remotely`);
	}
});
