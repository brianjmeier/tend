import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
	initialTransportState,
	isReconnectableCode,
	nextProbeAllowedAt,
	RECONNECTABLE_SSH_CODES,
	reduceTransport,
	REPROBE_BACKOFF_MS,
} from "../packages/core/src/transport-state.js";

const repoFile = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

test("initialTransportState is local with a clean failure counter", () => {
	assert.deepEqual(initialTransportState(), { status: "local", reason: "", failures: 0, lastFailureAt: 0 });
});

test("the reconnectable code set mirrors is_reconnectable() in tend_transport.rs", () => {
	assert.deepEqual(RECONNECTABLE_SSH_CODES, ["SSH_DISCONNECTED", "SSH_UNREACHABLE", "SSH_CONNECT_FAILED"]);
	for (const code of RECONNECTABLE_SSH_CODES) assert.equal(isReconnectableCode(code), true);
	// Auth / host-key / unknown-host are terminal: a retry can't fix them.
	for (const code of ["SSH_AUTH", "SSH_HOST_KEY", "SSH_UNKNOWN_HOST", "NOPE", ""]) {
		assert.equal(isReconnectableCode(code), false);
	}
	// Guard against drift: the Rust matcher must list exactly these codes.
	const rust = repoFile("src-tauri/src/tend_transport.rs");
	const match = rust.match(/pub fn is_reconnectable[\s\S]*?matches!\([\s\S]*?code,\s*([\s\S]*?)\)/);
	assert.ok(match, "is_reconnectable matches! block found");
	for (const code of RECONNECTABLE_SSH_CODES) assert.ok(match[1].includes(code), `Rust lists ${code}`);
	for (const code of ["SSH_AUTH", "SSH_HOST_KEY", "SSH_UNKNOWN_HOST"]) {
		assert.ok(!match[1].includes(code), `Rust does NOT reconnect on ${code}`);
	}
});

test("profileSelected enters connecting for remote, resets to local otherwise", () => {
	assert.equal(reduceTransport(initialTransportState(), { type: "profileSelected", isRemote: true }).status, "connecting");
	const connected = reduceTransport(initialTransportState(), { type: "profileSelected", isRemote: true });
	// Selecting local from any state resets fully.
	assert.deepEqual(reduceTransport(connected, { type: "profileSelected", isRemote: false }), initialTransportState());
});

test("a probe/command success on a remote profile becomes connected and clears backoff", () => {
	let state = reduceTransport(initialTransportState(), { type: "profileSelected", isRemote: true });
	state = reduceTransport(state, { type: "probeFailed", code: "SSH_DISCONNECTED", now: 1000 });
	assert.equal(state.status, "reconnecting");
	assert.equal(state.failures, 1);
	state = reduceTransport(state, { type: "probeOk" });
	assert.deepEqual(state, { status: "connected", reason: "", failures: 0, lastFailureAt: 0 });
});

test("success on a local profile stays local (nothing to connect to)", () => {
	const local = initialTransportState();
	assert.deepEqual(reduceTransport(local, { type: "commandOk" }), local);
	assert.deepEqual(reduceTransport(local, { type: "probeOk" }), local);
	// A failure while local is a no-op too.
	assert.deepEqual(reduceTransport(local, { type: "commandFailed", code: "SSH_DISCONNECTED", now: 5 }), local);
});

test("a reconnectable failure enters reconnecting and increments failures; non-reconnectable goes offline", () => {
	let state = reduceTransport(initialTransportState(), { type: "profileSelected", isRemote: true });
	state = reduceTransport(state, { type: "commandFailed", code: "SSH_DISCONNECTED", now: 100 });
	assert.equal(state.status, "reconnecting");
	assert.equal(state.failures, 1);
	assert.ok(state.reason);
	state = reduceTransport(state, { type: "probeFailed", code: "SSH_UNREACHABLE", now: 200 });
	assert.equal(state.status, "reconnecting");
	assert.equal(state.failures, 2);

	const offline = reduceTransport(state, { type: "probeFailed", code: "SSH_AUTH", now: 300 });
	assert.equal(offline.status, "offline");
	assert.match(offline.reason, /authentication/i);
});

test("nextProbeAllowedAt walks the 5s -> 15s -> 60s backoff and caps at 60s", () => {
	assert.equal(nextProbeAllowedAt(initialTransportState()), null, "local never re-probes");
	assert.equal(nextProbeAllowedAt({ status: "connected", failures: 0, lastFailureAt: 0 }), null);

	let state = reduceTransport(initialTransportState(), { type: "profileSelected", isRemote: true });
	state = reduceTransport(state, { type: "probeFailed", code: "SSH_DISCONNECTED", now: 1000 });
	assert.equal(nextProbeAllowedAt(state), 1000 + REPROBE_BACKOFF_MS[0]); // 5s
	state = reduceTransport(state, { type: "probeFailed", code: "SSH_DISCONNECTED", now: 6000 });
	assert.equal(nextProbeAllowedAt(state), 6000 + REPROBE_BACKOFF_MS[1]); // 15s
	state = reduceTransport(state, { type: "probeFailed", code: "SSH_DISCONNECTED", now: 21000 });
	assert.equal(nextProbeAllowedAt(state), 21000 + REPROBE_BACKOFF_MS[2]); // 60s
	// Every failure past the table clamps to the last (60s) step.
	state = reduceTransport(state, { type: "probeFailed", code: "SSH_DISCONNECTED", now: 81000 });
	assert.equal(nextProbeAllowedAt(state), 81000 + REPROBE_BACKOFF_MS[2]);
});

test("an offline (non-reconnectable) state schedules no re-probe", () => {
	let state = reduceTransport(initialTransportState(), { type: "profileSelected", isRemote: true });
	state = reduceTransport(state, { type: "probeFailed", code: "SSH_HOST_KEY", now: 500 });
	assert.equal(state.status, "offline");
	assert.equal(nextProbeAllowedAt(state), null);
});
