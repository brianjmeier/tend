// app/tend-client.js
// The transport-bound IPC client. There is ONE choke point for every context
// command (`invokeTend`), and transport stamping now happens INSIDE it — not
// hand-stamped at each of the ~17 call sites. A forgotten call site can no longer
// silently run locally under a remote profile: stamping is centralized and
// opt-OUT (a small allowlist of commands that must stay local), not opt-IN.
//
// Two layers:
//   - rawInvoke(command, request): the pure transport (Tauri IPC vs serve HTTP).
//     Identical { command, request } envelope on both; returns the IpcResult
//     contract. Holds no profile/transport knowledge.
//   - invokeTend(command, request): stamps the resolved transport profile onto
//     the request (via applyTransport) UNLESS the command is in
//     LOCAL_ONLY_COMMANDS, then delegates to rawInvoke.
//
// The client is created with accessors for the live profile + state dir so it
// always reads the CURRENT selection (a profile switch must affect in-flight
// command construction), mirroring the previous `applyTransport(req, activeProfile,
// currentStateDir())` call.

import { httpInvokeBody } from "./transport-invoke.js";
import { applyTransport } from "./transport-profile.js";

// Commands that must NOT carry the transport profile — they are deliberately
// LOCAL on every transport:
//   - tend_ssh_hosts / tend_models: read the operator's own machine
//     ($HOME/.ssh/config, local `pi --list-models`), never the remote devbox.
//   - tend_session_terminal_write / _resize: act on the in-memory
//     TerminalManager keyed by sessionId/terminalId only; the native handlers take
//     no transport and never load app state, so stamping them is inert at best and
//     a contract drift at worst.
// This set is the audited exclusion list from the B7 choke-point move: every other
// command was hand-stamped before and stays stamped now.
export const LOCAL_ONLY_COMMANDS = new Set([
	"tend_ssh_hosts",
	"tend_models",
	"tend_session_terminal_write",
	"tend_session_terminal_resize",
]);

/**
 * Build the transport-bound client. `getProfile()` returns the active transport
 * profile; `getStateDir()` returns the resolved tend-state dir (board state or
 * profile default). Both are read per call so the live selection always applies.
 */
export function createTendClient({ getProfile, getStateDir, scope = globalThis } = {}) {
	// The pure transport. Desktop uses the Tauri command bridge; browser (serve)
	// uses fetch against the loopback HTTP endpoint. Both serialize the SAME
	// { command, request } dispatch envelope and return the SAME IpcResult, so
	// every call site is transport-agnostic.
	async function rawInvoke(command, request) {
		const tauriInvoke = scope.window?.__TAURI__?.core?.invoke;
		if (typeof tauriInvoke === "function") {
			return tauriInvoke("tend_dispatch", { request: { command, request } });
		}
		const serve = scope.window?.__TEND_SERVE__;
		if (serve) {
			try {
				const res = await fetch(`${serve.base}/invoke`, {
					method: "POST",
					headers: {
						"content-type": "application/json",
						authorization: `Bearer ${serve.token}`,
					},
					body: JSON.stringify(httpInvokeBody(command, request)),
				});
				if (!res.ok) return { ok: false, code: `HTTP_${res.status}`, message: await res.text() };
				return await res.json();
			} catch (error) {
				return { ok: false, code: "TRANSPORT_ERROR", message: String(error?.message ?? error) };
			}
		}
		return { ok: false, code: "TAURI_UNAVAILABLE", message: "Tauri command bridge is not available" };
	}

	// The single command entry point. Stamps the active transport onto the request
	// in place (so the request the caller built is the one that ships), except for
	// the local-only allowlist. A request object is required for stampable commands;
	// callers already pass one (even if `{}`).
	async function invokeTend(command, request) {
		if (!LOCAL_ONLY_COMMANDS.has(command) && request && typeof request === "object") {
			applyTransport(request, getProfile(), getStateDir());
		}
		return rawInvoke(command, request);
	}

	return { invokeTend, rawInvoke };
}
