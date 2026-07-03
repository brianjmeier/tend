// app/transport-state.js
// DOM-free transport-STATE reducer. Where transport-profile.js answers "where do
// commands run", this answers "is that transport currently reachable, and if not,
// can we recover?". A profile switch, a connection probe, or a command outcome is
// fed in as an input event; the reducer folds it into one of five states plus a
// re-probe backoff schedule the caller uses to pace recovery.
//
// Shared by the webview renderer (app/main.js) and node tests
// (src/transport-state.test.mjs); holds no DOM references.
//
// States:
//   local        — the active profile is local; nothing to probe.
//   connecting    — a remote profile was selected; the first probe is in flight.
//   connected     — a probe or command succeeded on the remote profile.
//   reconnecting  — a reconnectable SSH failure dropped the live connection; the
//                   caller re-probes on the backoff schedule below.
//   offline       — a non-reconnectable failure (auth / host-key / unknown host),
//                   or local with no bridge; carries a human `reason`. A retry
//                   can't fix these, so no re-probe is scheduled.

// Reconnectable SSH error codes. MIRRORS is_reconnectable() in
// src-tauri/src/tend_transport.rs — a classified failure is retryable only when
// tearing down the stale master and re-probing once could plausibly fix it
// (dropped master, unreachable-but-maybe-back, generic connect failure). Auth,
// host-key, and unknown-host are deliberately excluded: a retry can't fix them and
// hammering the host is harmful. Keep this set in lockstep with the Rust list.
export const RECONNECTABLE_SSH_CODES = ["SSH_DISCONNECTED", "SSH_UNREACHABLE", "SSH_CONNECT_FAILED"];

// Re-probe backoff schedule (ms): first retry after 5s, then 15s, then 60s, and
// 60s thereafter. Indexed by the number of consecutive failures already seen (so
// the first failure schedules attempts[0] = 5s).
export const REPROBE_BACKOFF_MS = [5000, 15000, 60000];

/** True when a classified SSH failure code is worth re-probing (mirrors Rust). */
export function isReconnectableCode(code) {
	return RECONNECTABLE_SSH_CODES.includes(code);
}

/** The zero-config starting state: local transport, nothing to probe. */
export function initialTransportState() {
	return { status: "local", reason: "", failures: 0, lastFailureAt: 0 };
}

// Fold one input event into the next transport state. Pure: never mutates `state`,
// always returns a fresh object. Inputs:
//   { type: "profileSelected", isRemote }
//   { type: "probeOk" }                     — a connection probe succeeded
//   { type: "probeFailed", code, now }      — a probe failed with a classified code
//   { type: "commandOk" }                   — any command succeeded (implies live)
//   { type: "commandFailed", code, now }    — a command failed with a classified code
export function reduceTransport(state, input) {
	const prev = state ?? initialTransportState();
	switch (input?.type) {
		case "profileSelected":
			// Selecting local clears everything; selecting a remote enters the probing
			// (connecting) state with a clean failure counter.
			return input.isRemote
				? { status: "connecting", reason: "", failures: 0, lastFailureAt: 0 }
				: initialTransportState();
		case "probeOk":
		case "commandOk":
			// Any success means the transport is live: clear the reason and the backoff
			// counter so the next failure starts the schedule fresh. A success on a local
			// profile stays local (nothing to be "connected" to).
			if (prev.status === "local") return prev;
			return { status: "connected", reason: "", failures: 0, lastFailureAt: 0 };
		case "probeFailed":
		case "commandFailed":
			return reduceFailure(prev, input.code, input.now ?? 0);
		default:
			return prev;
	}
}

// A classified failure: reconnectable codes advance the backoff counter and enter
// (or stay in) `reconnecting`; anything else is a terminal `offline` with a reason.
function reduceFailure(prev, code, now) {
	if (prev.status === "local") return prev;
	if (isReconnectableCode(code)) {
		return {
			status: "reconnecting",
			reason: reasonForCode(code),
			failures: prev.failures + 1,
			lastFailureAt: now,
		};
	}
	return { status: "offline", reason: reasonForCode(code), failures: prev.failures, lastFailureAt: now };
}

// The earliest timestamp (ms epoch) at which the caller should re-probe while in
// the `reconnecting` state, from the backoff schedule and the last failure time.
// Returns null when no re-probe is pending (not reconnecting, or never failed).
export function nextProbeAllowedAt(state) {
	if (!state || state.status !== "reconnecting" || state.failures < 1) return null;
	// failures is 1-based (the first failure sets it to 1); index the schedule at
	// failures-1 and clamp to the last (60s) step for every failure past the table.
	const index = Math.min(state.failures - 1, REPROBE_BACKOFF_MS.length - 1);
	return state.lastFailureAt + REPROBE_BACKOFF_MS[index];
}

// A short, human reason for a classified SSH code, shown in the connection pill's
// title / the board overlay so the failure is legible without opening logs.
function reasonForCode(code) {
	switch (code) {
		case "SSH_DISCONNECTED":
			return "Remote connection lost.";
		case "SSH_UNREACHABLE":
			return "Remote host is unreachable.";
		case "SSH_CONNECT_FAILED":
			return "Couldn’t connect to the remote host.";
		case "SSH_AUTH":
			return "SSH authentication failed.";
		case "SSH_HOST_KEY":
			return "SSH host key verification failed.";
		case "SSH_UNKNOWN_HOST":
			return "Couldn’t resolve the SSH host.";
		default:
			return code ? `Transport error (${code}).` : "Transport error.";
	}
}
